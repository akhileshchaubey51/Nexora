import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { getPrisma } from '../db/client.js';
import { verifyAccessToken, type AccessTokenPayload } from '../utils/crypto.js';
import { registerNotificationEmitter } from '../services/notificationService.js';
import { registerChatBroadcaster } from '../routes/chatRoutes.js';
import { recordAuditLog } from '../services/auditService.js';

interface AuthedSocket extends Socket {
  auth?: AccessTokenPayload;
  displayName?: string;
}

interface RoomPeer {
  socketId: string;
  userId: string;
  displayName: string;
  avatarUrl?: string | null;
  role: string;
  isMuted: boolean;
  isCameraOff: boolean;
  isScreenSharing: boolean;
  isHandRaised: boolean;
}

const meetingRooms = new Map<string, Map<string, RoomPeer>>();

export function getActiveMeetingUserIds(meetingId: string): string[] {
  const roomMap = meetingRooms.get(meetingId);
  if (!roomMap) return [];
  return Array.from(new Set(Array.from(roomMap.values()).map((p) => p.userId)));
}

export function setupSocketServer(httpServer: HttpServer) {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: env.allowedOrigins,
      credentials: true,
    },
  });

  registerNotificationEmitter((userId, event, payload) => {
    io.to(`user:${userId}`).emit(event, payload);
  });

  registerChatBroadcaster((channelId, event, payload) => {
    io.to(`channel:${channelId}`).emit(event, payload);
  });

  io.use(async (socket: AuthedSocket, next) => {
    try {
      const token =
        (typeof socket.handshake.auth?.token === 'string' && socket.handshake.auth.token) ||
        '';
      if (!token) {
        next(new Error('UNAUTHORIZED'));
        return;
      }

      const payload = verifyAccessToken(token);
      const prisma = getPrisma();
      const session = await prisma.session.findUnique({
        where: { id: payload.sessionId },
        include: {
          user: { select: { status: true, profile: { select: { displayName: true } } } },
        },
      });

      if (!session || session.revokedAt || session.expiresAt < new Date() || session.user.status === 'SUSPENDED') {
        next(new Error('SESSION_INVALID'));
        return;
      }

      socket.auth = payload;
      socket.displayName = session.user.profile?.displayName || payload.email;
      next();
    } catch {
      next(new Error('INVALID_TOKEN'));
    }
  });

  io.on('connection', async (socket: AuthedSocket) => {
    const userId = socket.auth!.sub;
    const prisma = getPrisma();

    socket.join(`user:${userId}`);

    // Update online presence
    await prisma.profile.updateMany({
      where: { userId },
      data: { presenceStatus: 'ONLINE', lastSeenAt: new Date() },
    });
    io.emit('presence:update', { userId, status: 'ONLINE' });

    // --- Channel Chat ---
    socket.on('channel:join', async (channelId: string) => {
      if (typeof channelId !== 'string') return;
      const membership = await prisma.channelMember.findUnique({
        where: { channelId_userId: { channelId, userId } },
      });
      if (membership) {
        socket.join(`channel:${channelId}`);
      }
    });

    socket.on('channel:leave', (channelId: string) => {
      socket.leave(`channel:${channelId}`);
    });

    socket.on('chat:typing', (data: { channelId: string; isTyping: boolean }) => {
      if (!data?.channelId) return;
      socket.to(`channel:${data.channelId}`).emit('chat:typing', {
        channelId: data.channelId,
        userId,
        displayName: socket.displayName,
        isTyping: Boolean(data.isTyping),
      });
    });

    // --- Whiteboard Collaboration ---
    socket.on('whiteboard:join', (boardId: string) => {
      if (typeof boardId !== 'string') return;
      socket.join(`board:${boardId}`);
    });

    socket.on('whiteboard:leave', (boardId: string) => {
      socket.leave(`board:${boardId}`);
    });

    socket.on('whiteboard:cursor', (data: { boardId: string; x: number; y: number; color?: string }) => {
      if (!data?.boardId) return;
      socket.to(`board:${data.boardId}`).emit('whiteboard:cursor', {
        userId,
        displayName: socket.displayName,
        x: data.x,
        y: data.y,
        color: data.color || '#24C8E8',
      });
    });

    socket.on('whiteboard:op', (data: { boardId: string; op: unknown }) => {
      if (!data?.boardId) return;
      socket.to(`board:${data.boardId}`).emit('whiteboard:op', data.op);
    });

    socket.on('meeting:whiteboard-focus', (data: { meetingId: string; active: boolean; boardId?: string }) => {
      if (!data?.meetingId) return;
      socket.to(`meeting:${data.meetingId}`).emit('meeting:whiteboard-focus', {
        meetingId: data.meetingId,
        active: Boolean(data.active),
        boardId: data.boardId,
        presenterName: socket.displayName,
        presenterId: userId,
      });
    });

    // --- WebRTC Meeting Signaling & Controls ---
    socket.on(
      'meeting:join',
      async (data: { meetingId: string; isMuted?: boolean; isCameraOff?: boolean }) => {
        if (!data?.meetingId) return;
        const participant = await prisma.meetingParticipant.findUnique({
          where: { meetingId_userId: { meetingId: data.meetingId, userId } },
          include: { user: { select: { profile: true } } },
        });

        socket.join(`meeting:${data.meetingId}`);

        if (!participant || participant.admissionStatus === 'WAITING') {
          socket.to(`meeting:${data.meetingId}`).emit('meeting:waiting-updated', {
            meetingId: data.meetingId,
            userId,
            displayName: socket.displayName,
          });
          return;
        }

        if (participant.admissionStatus !== 'ADMITTED') return;

        if (!meetingRooms.has(data.meetingId)) {
          meetingRooms.set(data.meetingId, new Map());
        }
        const roomMap = meetingRooms.get(data.meetingId)!;
        const peer: RoomPeer = {
          socketId: socket.id,
          userId,
          displayName: participant.user.profile?.displayName || socket.displayName || 'Participant',
          avatarUrl: participant.user.profile?.avatarUrl,
          role: participant.role,
          isMuted: Boolean(data.isMuted ?? participant.isMuted),
          isCameraOff: Boolean(data.isCameraOff ?? participant.isCameraOff),
          isScreenSharing: false,
          isHandRaised: participant.isHandRaised,
        };
        roomMap.set(socket.id, peer);

        // Send current peers to joiner
        socket.emit('meeting:peers', {
          meetingId: data.meetingId,
          peers: Array.from(roomMap.values()).filter((p) => p.socketId !== socket.id),
        });

        // Notify existing peers
        socket.to(`meeting:${data.meetingId}`).emit('meeting:peer-joined', peer);

        await prisma.profile.updateMany({
          where: { userId },
          data: { presenceStatus: 'IN_MEETING' },
        });
      }
    );

    socket.on('webrtc:signal', (data: { targetSocketId: string; meetingId: string; signal: unknown }) => {
      if (!data?.targetSocketId) return;
      io.to(data.targetSocketId).emit('webrtc:signal', {
        fromSocketId: socket.id,
        fromUserId: userId,
        meetingId: data.meetingId,
        signal: data.signal,
      });
    });

    socket.on(
      'meeting:media-state',
      async (data: {
        meetingId: string;
        isMuted?: boolean;
        isCameraOff?: boolean;
        isScreenSharing?: boolean;
        isHandRaised?: boolean;
      }) => {
        const meeting = await prisma.meeting.findUnique({
          where: { id: data.meetingId },
          include: { settings: true },
        });
        const isModerator =
          meeting?.hostId === userId ||
          ['PLATFORM_ADMIN', 'TEAM_ADMIN', 'MEETING_HOST'].includes(socket.auth!.role);

        // Enforce host/leader condition locks on regular members
        const enforced = { ...data };
        if (!isModerator && meeting?.settings) {
          if (!meeting.settings.allowMic && enforced.isMuted === false) {
            enforced.isMuted = true;
          }
          if (!meeting.settings.allowCamera && enforced.isCameraOff === false) {
            enforced.isCameraOff = true;
          }
          if (!meeting.settings.allowScreenShare && enforced.isScreenSharing === true) {
            enforced.isScreenSharing = false;
          }
        }

        const roomMap = meetingRooms.get(data.meetingId);
        const peer = roomMap?.get(socket.id);
        if (peer) {
          if (enforced.isMuted !== undefined) peer.isMuted = enforced.isMuted;
          if (enforced.isCameraOff !== undefined) peer.isCameraOff = enforced.isCameraOff;
          if (enforced.isScreenSharing !== undefined) peer.isScreenSharing = enforced.isScreenSharing;
          if (enforced.isHandRaised !== undefined) peer.isHandRaised = enforced.isHandRaised;
        }
        socket.to(`meeting:${data.meetingId}`).emit('meeting:peer-updated', {
          socketId: socket.id,
          userId,
          ...enforced,
        });
      }
    );

    socket.on('meeting:reaction', (data: { meetingId: string; emoji: string }) => {
      if (!data?.meetingId || !data?.emoji) return;
      io.to(`meeting:${data.meetingId}`).emit('meeting:reaction', {
        userId,
        displayName: socket.displayName,
        emoji: data.emoji,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      });
    });

    socket.on('meeting:caption', (data: { meetingId: string; text: string; language: string; timestamp: string }) => {
      if (!data?.meetingId || !data?.text) return;
      socket.to(`meeting:${data.meetingId}`).emit('meeting:caption', {
        userId,
        speaker: socket.displayName,
        text: data.text,
        language: data.language,
        timestamp: data.timestamp,
      });
    });

    socket.on('meeting:host-broadcast', (data: { meetingId: string; action: string; targetUserId?: string }) => {
      if (!data?.meetingId) return;
      io.to(`meeting:${data.meetingId}`).emit('meeting:host-event', data);
      if (data.targetUserId) {
        io.to(`user:${data.targetUserId}`).emit('meeting:host-event', data);
      }
    });

    const leaveAllMeetingRooms = () => {
      for (const [meetingId, roomMap] of meetingRooms.entries()) {
        if (roomMap.has(socket.id)) {
          roomMap.delete(socket.id);
          socket.to(`meeting:${meetingId}`).emit('meeting:peer-left', {
            socketId: socket.id,
            userId,
          });
          const stillInRoom = Array.from(roomMap.values()).some((p) => p.userId === userId);
          if (!stillInRoom) {
            const leftTime = new Date();
            prisma.meetingParticipant
              .updateMany({
                where: { meetingId, userId, admissionStatus: 'ADMITTED' },
                data: { leftAt: leftTime },
              })
              .catch(() => undefined);
            recordAuditLog({
              actorId: userId,
              action: 'MEETING_ATTENDANCE_LEAVE',
              targetType: 'Meeting',
              targetId: meetingId,
              metadata: { at: leftTime.toISOString(), source: 'disconnect' },
            }).catch(() => undefined);
          }
          if (roomMap.size === 0) {
            meetingRooms.delete(meetingId);
          }
        }
      }
    };

    socket.on('meeting:leave', (meetingId: string) => {
      socket.leave(`meeting:${meetingId}`);
      const roomMap = meetingRooms.get(meetingId);
      if (roomMap?.has(socket.id)) {
        roomMap.delete(socket.id);
        socket.to(`meeting:${meetingId}`).emit('meeting:peer-left', {
          socketId: socket.id,
          userId,
        });
        const stillInRoom = Array.from(roomMap.values()).some((p) => p.userId === userId);
        if (!stillInRoom) {
          const leftTime = new Date();
          prisma.meetingParticipant
            .updateMany({
              where: { meetingId, userId, admissionStatus: 'ADMITTED' },
              data: { leftAt: leftTime },
            })
            .catch(() => undefined);
          recordAuditLog({
            actorId: userId,
            action: 'MEETING_ATTENDANCE_LEAVE',
            targetType: 'Meeting',
            targetId: meetingId,
            metadata: { at: leftTime.toISOString(), source: 'socket-leave' },
          }).catch(() => undefined);
        }
      }
    });

    socket.on('disconnect', async () => {
      leaveAllMeetingRooms();
      const sockets = await io.in(`user:${userId}`).fetchSockets();
      if (sockets.length === 0) {
        await prisma.profile.updateMany({
          where: { userId },
          data: { presenceStatus: 'OFFLINE', lastSeenAt: new Date() },
        });
        io.emit('presence:update', { userId, status: 'OFFLINE' });
      }
      logger.debug({ userId, socketId: socket.id }, 'Socket disconnected');
    });
  });

  return io;
}
