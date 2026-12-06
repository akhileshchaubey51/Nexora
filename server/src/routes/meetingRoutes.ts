import { Router } from 'express';
import { z } from 'zod';
import { CreateMeetingSchema } from '@nexora/shared';
import { AccessToken } from 'livekit-server-sdk';
import { requireAuth } from '../middleware/auth.js';
import { getPrisma } from '../db/client.js';
import { env, isLiveKitConfigured } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { generateMeetingCode, generateOpaqueToken } from '../utils/crypto.js';
import { recordAuditLog } from '../services/auditService.js';
import { createNotification } from '../services/notificationService.js';
import { getActiveMeetingUserIds } from '../sockets/index.js';

function formatDurationSeconds(totalSec: number): string {
  const sec = Math.max(0, Math.round(totalSec));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${rem}s`;
  if (mins > 0) return `${mins}m ${rem}s`;
  return `${rem}s`;
}

export const meetingRouter = Router();
meetingRouter.use(requireAuth);

function buildIceServers() {
  const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
    { urls: env.stunUrls },
  ];
  if (env.turnUrl) {
    iceServers.push({
      urls: env.turnUrl,
      ...(env.turnUsername ? { username: env.turnUsername } : {}),
      ...(env.turnCredential ? { credential: env.turnCredential } : {}),
    });
  }
  return iceServers;
}

meetingRouter.get('/ice-config', (_req, res) => {
  res.json({
    mode: isLiveKitConfigured() ? 'livekit' : 'webrtc-mesh',
    livekitUrl: isLiveKitConfigured() ? env.livekitUrl : null,
    iceServers: buildIceServers(),
  });
});

meetingRouter.get('/', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const meetings = await prisma.meeting.findMany({
      where: {
        ...(status ? { status: status as never } : {}),
      },
      include: {
        host: { select: { id: true, email: true, profile: true } },
        team: { select: { id: true, name: true } },
        settings: true,
        participants: {
          include: { user: { select: { id: true, email: true, profile: true } } },
        },
        summary: { select: { id: true, summaryText: true, generatedAt: true } },
      },
      orderBy: [{ status: 'asc' }, { scheduledAt: 'asc' }, { createdAt: 'desc' }],
    });
    res.json({ meetings });
  } catch (err) {
    next(err);
  }
});

meetingRouter.post('/', async (req, res, next) => {
  try {
    const data = CreateMeetingSchema.parse(req.body);
    const prisma = getPrisma();
    const code = generateMeetingCode();
    const isInstant = !data.scheduledAt;

    const meeting = await prisma.meeting.create({
      data: {
        code,
        title: data.title,
        description: data.description ?? null,
        hostId: req.auth!.sub,
        teamId: data.teamId ?? null,
        status: isInstant ? 'LIVE' : 'SCHEDULED',
        scheduledAt: data.scheduledAt ? new Date(data.scheduledAt) : new Date(),
        startedAt: isInstant ? new Date() : null,
        waitingRoomEnabled: data.waitingRoomEnabled,
        recordingConsentRequired: data.recordingConsentRequired,
        settings: {
          create: {
            allowScreenShare: data.allowScreenShare,
            allowWhiteboard: data.allowWhiteboard,
            muteOnEntry: data.muteOnEntry,
          },
        },
        participants: {
          create: {
            userId: req.auth!.sub,
            role: 'HOST',
            admissionStatus: 'ADMITTED',
            joinedAt: isInstant ? new Date() : null,
          },
        },
        channels: {
          create: {
            type: 'MEETING',
            name: `${data.title} Chat`,
            createdById: req.auth!.sub,
            members: { create: { userId: req.auth!.sub } },
          },
        },
        whiteboards: {
          create: {
            title: `${data.title} Board`,
            ownerId: req.auth!.sub,
            teamId: data.teamId ?? null,
          },
        },
      },
      include: {
        host: { select: { id: true, email: true, profile: true } },
        settings: true,
        channels: { select: { id: true } },
        whiteboards: { select: { id: true } },
      },
    });

    await recordAuditLog({
      actorId: req.auth!.sub,
      action: 'MEETING_CREATE',
      targetType: 'Meeting',
      targetId: meeting.id,
      ipAddress: req.ip,
      metadata: { code: meeting.code, title: meeting.title },
    });

    res.status(201).json({ meeting });
  } catch (err) {
    next(err);
  }
});

meetingRouter.get('/:idOrCode', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const key = req.params.idOrCode;
    const meeting = await prisma.meeting.findFirst({
      where: { OR: [{ id: key }, { code: key.toUpperCase() }] },
      include: {
        host: { select: { id: true, email: true, profile: true } },
        team: { select: { id: true, name: true } },
        settings: true,
        participants: {
          include: { user: { select: { id: true, email: true, profile: true } } },
        },
        channels: { select: { id: true, name: true } },
        whiteboards: { select: { id: true, title: true } },
        transcript: true,
        summary: true,
      },
    });
    if (!meeting) throw new AppError(404, 'MEETING_NOT_FOUND', 'Meeting was not found.');
    res.json({ meeting });
  } catch (err) {
    next(err);
  }
});

meetingRouter.post('/:id/join', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const userId = req.auth!.sub;
    const meeting = await prisma.meeting.findFirst({
      where: { OR: [{ id: req.params.id }, { code: req.params.id.toUpperCase() }] },
      include: { settings: true, channels: true },
    });
    if (!meeting) throw new AppError(404, 'MEETING_NOT_FOUND', 'Meeting not found.');
    if (meeting.status === 'ENDED' || meeting.status === 'CANCELLED') {
      throw new AppError(410, 'MEETING_ENDED', 'This meeting has already ended.');
    }

    const isHost = meeting.hostId === userId || req.auth!.role === 'PLATFORM_ADMIN';
    if (meeting.isLocked && !isHost) {
      throw new AppError(403, 'MEETING_LOCKED', 'This meeting is locked by the host.');
    }

    const existing = await prisma.meetingParticipant.findUnique({
      where: { meetingId_userId: { meetingId: meeting.id, userId } },
    });

    if (existing?.admissionStatus === 'REMOVED' || existing?.admissionStatus === 'DENIED') {
      throw new AppError(403, 'ADMISSION_DENIED', 'You cannot join this meeting.');
    }

    const shouldWait = meeting.waitingRoomEnabled && !isHost && existing?.admissionStatus !== 'ADMITTED';
    const nextStatus = shouldWait ? 'WAITING' : 'ADMITTED';

    const participant = await prisma.meetingParticipant.upsert({
      where: { meetingId_userId: { meetingId: meeting.id, userId } },
      update: {
        admissionStatus: nextStatus,
        leftAt: null,
        ...(nextStatus === 'ADMITTED' ? { joinedAt: new Date() } : {}),
      },
      create: {
        meetingId: meeting.id,
        userId,
        role: isHost ? 'HOST' : 'PARTICIPANT',
        admissionStatus: nextStatus,
        isMuted: Boolean(meeting.settings?.muteOnEntry && !isHost),
        joinedAt: nextStatus === 'ADMITTED' ? new Date() : null,
      },
      include: { user: { select: { id: true, email: true, profile: true } } },
    });

    if (meeting.status === 'SCHEDULED' && isHost) {
      await prisma.meeting.update({
        where: { id: meeting.id },
        data: { status: 'LIVE', startedAt: new Date() },
      });
    }

    if (nextStatus === 'ADMITTED') {
      await recordAuditLog({
        actorId: userId,
        action: 'MEETING_ATTENDANCE_JOIN',
        targetType: 'Meeting',
        targetId: meeting.id,
        metadata: { at: new Date().toISOString() },
      });
    }

    // Ensure admitted participants are added to the meeting chat channel
    const meetingChannel = meeting.channels[0];
    if (nextStatus === 'ADMITTED' && meetingChannel) {
      await prisma.channelMember.upsert({
        where: { channelId_userId: { channelId: meetingChannel.id, userId } },
        update: {},
        create: { channelId: meetingChannel.id, userId },
      });
    }

    let livekitToken: string | null = null;
    if (nextStatus === 'ADMITTED' && isLiveKitConfigured()) {
      const at = new AccessToken(env.livekitApiKey, env.livekitApiSecret, {
        identity: userId,
        name: participant.user.profile?.displayName || req.auth!.email,
      });
      at.addGrant({
        roomJoin: true,
        room: meeting.code,
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
      });
      livekitToken = await at.toJwt();
    }

    res.json({
      meetingId: meeting.id,
      admissionStatus: nextStatus,
      participant,
      mediaMode: isLiveKitConfigured() ? 'livekit' : 'webrtc-mesh',
      livekitUrl: isLiveKitConfigured() ? env.livekitUrl : null,
      livekitToken,
      iceServers: buildIceServers(),
    });
  } catch (err) {
    next(err);
  }
});

meetingRouter.post('/:id/invite', async (req, res, next) => {
  try {
    const { email } = z.object({ email: z.string().email() }).parse(req.body);
    const prisma = getPrisma();
    const meeting = await prisma.meeting.findUnique({ where: { id: req.params.id } });
    if (!meeting) throw new AppError(404, 'MEETING_NOT_FOUND', 'Meeting not found.');

    const normalized = email.trim().toLowerCase();
    const invitee = await prisma.user.findUnique({ where: { email: normalized } });
    const invitation = await prisma.meetingInvitation.create({
      data: {
        meetingId: meeting.id,
        inviterId: req.auth!.sub,
        inviteeEmail: normalized,
        inviteeId: invitee?.id ?? null,
        token: generateOpaqueToken(20),
        expiresAt: new Date(Date.now() + 7 * 86400 * 1000),
      },
    });

    if (invitee) {
      await createNotification({
        userId: invitee.id,
        type: 'MEETING_INVITE',
        title: `Meeting invitation: ${meeting.title}`,
        body: `Code ${meeting.code} — Click to open meeting lobby.`,
        link: `/meetings/${meeting.code}`,
        metadata: { meetingId: meeting.id, code: meeting.code },
      });
    }

    res.status(201).json({ invitation });
  } catch (err) {
    next(err);
  }
});

meetingRouter.patch('/:id/host-action', async (req, res, next) => {
  try {
    const body = z
      .object({
        action: z.enum([
          'ADMIT',
          'DENY',
          'REMOVE',
          'LOCK',
          'UNLOCK',
          'MUTE_ALL',
          'END_MEETING',
          'TOGGLE_WAITING_ROOM',
          'TOGGLE_MIC_LOCK',
          'TOGGLE_CAMERA_LOCK',
          'TOGGLE_SCREEN_LOCK',
          'TOGGLE_CHAT_LOCK',
        ]),
        targetUserId: z.string().optional(),
      })
      .parse(req.body);

    const prisma = getPrisma();
    const meeting = await prisma.meeting.findUnique({
      where: { id: req.params.id },
      include: { settings: true },
    });
    if (!meeting) throw new AppError(404, 'MEETING_NOT_FOUND', 'Meeting not found.');

    const isAuthorized =
      meeting.hostId === req.auth!.sub ||
      req.auth!.role === 'PLATFORM_ADMIN' ||
      req.auth!.role === 'TEAM_ADMIN' ||
      req.auth!.role === 'MEETING_HOST';
    if (!isAuthorized) {
      throw new AppError(
        403,
        'HOST_ONLY',
        'Only the meeting creator, host, or team leader can perform this control.'
      );
    }

    if (body.action === 'LOCK' || body.action === 'UNLOCK') {
      await prisma.meeting.update({
        where: { id: meeting.id },
        data: { isLocked: body.action === 'LOCK' },
      });
    } else if (body.action === 'TOGGLE_WAITING_ROOM') {
      await prisma.meeting.update({
        where: { id: meeting.id },
        data: { waitingRoomEnabled: !meeting.waitingRoomEnabled },
      });
    } else if (body.action === 'TOGGLE_MIC_LOCK') {
      const nextAllow = !(meeting.settings?.allowMic ?? true);
      await prisma.meetingSettings.upsert({
        where: { meetingId: meeting.id },
        update: { allowMic: nextAllow },
        create: { meetingId: meeting.id, allowMic: nextAllow },
      });
      if (!nextAllow) {
        await prisma.meetingParticipant.updateMany({
          where: { meetingId: meeting.id, userId: { not: meeting.hostId } },
          data: { isMuted: true },
        });
      }
    } else if (body.action === 'TOGGLE_CAMERA_LOCK') {
      const nextAllow = !(meeting.settings?.allowCamera ?? true);
      await prisma.meetingSettings.upsert({
        where: { meetingId: meeting.id },
        update: { allowCamera: nextAllow },
        create: { meetingId: meeting.id, allowCamera: nextAllow },
      });
      if (!nextAllow) {
        await prisma.meetingParticipant.updateMany({
          where: { meetingId: meeting.id, userId: { not: meeting.hostId } },
          data: { isCameraOff: true },
        });
      }
    } else if (body.action === 'TOGGLE_SCREEN_LOCK') {
      const nextAllow = !(meeting.settings?.allowScreenShare ?? true);
      await prisma.meetingSettings.upsert({
        where: { meetingId: meeting.id },
        update: { allowScreenShare: nextAllow },
        create: { meetingId: meeting.id, allowScreenShare: nextAllow },
      });
    } else if (body.action === 'TOGGLE_CHAT_LOCK') {
      const nextAllow = !(meeting.settings?.allowChat ?? true);
      await prisma.meetingSettings.upsert({
        where: { meetingId: meeting.id },
        update: { allowChat: nextAllow },
        create: { meetingId: meeting.id, allowChat: nextAllow },
      });
    } else if (body.action === 'END_MEETING') {
      const endTime = new Date();
      await prisma.meeting.update({
        where: { id: meeting.id },
        data: { status: 'ENDED', endedAt: endTime },
      });
      await prisma.meetingParticipant.updateMany({
        where: { meetingId: meeting.id, admissionStatus: 'ADMITTED', leftAt: null },
        data: { leftAt: endTime },
      });
    } else if (body.action === 'MUTE_ALL') {
      await prisma.meetingParticipant.updateMany({
        where: { meetingId: meeting.id, userId: { not: meeting.hostId } },
        data: { isMuted: true },
      });
    } else if (body.targetUserId) {
      if (body.action === 'REMOVE' || body.action === 'DENY') {
        const targetUser = await prisma.user.findUnique({
          where: { id: body.targetUserId },
          select: { id: true, role: true },
        });
        if (
          body.targetUserId === meeting.hostId ||
          targetUser?.role === 'PLATFORM_ADMIN'
        ) {
          throw new AppError(
            403,
            'CANNOT_REMOVE_ADMIN',
            'Team leaders and hosts cannot remove the meeting creator or workspace admin.'
          );
        }
      }
      const statusMap = {
        ADMIT: 'ADMITTED',
        DENY: 'DENIED',
        REMOVE: 'REMOVED',
      } as const;
      await prisma.meetingParticipant.updateMany({
        where: { meetingId: meeting.id, userId: body.targetUserId },
        data: {
          admissionStatus: statusMap[body.action as keyof typeof statusMap],
          ...(body.action === 'ADMIT' ? { joinedAt: new Date(), leftAt: null } : { leftAt: new Date() }),
        },
      });
      if (body.action === 'ADMIT' || body.action === 'REMOVE') {
        await recordAuditLog({
          actorId: body.targetUserId,
          action: body.action === 'ADMIT' ? 'MEETING_ATTENDANCE_JOIN' : 'MEETING_ATTENDANCE_LEAVE',
          targetType: 'Meeting',
          targetId: meeting.id,
          metadata: { by: req.auth!.sub, via: body.action },
        });
      }
    }

    await recordAuditLog({
      actorId: req.auth!.sub,
      action: `MEETING_${body.action}`,
      targetType: 'Meeting',
      targetId: meeting.id,
      metadata: { targetUserId: body.targetUserId },
    });

    const updated = await prisma.meeting.findUnique({
      where: { id: meeting.id },
      include: {
        settings: true,
        participants: {
          include: { user: { select: { id: true, email: true, role: true, profile: true } } },
        },
      },
    });
    res.json({ meeting: updated });
  } catch (err) {
    next(err);
  }
});

meetingRouter.post('/:id/leave', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const leftTime = new Date();
    await prisma.meetingParticipant.updateMany({
      where: { meetingId: req.params.id, userId: req.auth!.sub },
      data: { admissionStatus: 'LEFT', leftAt: leftTime },
    });
    await recordAuditLog({
      actorId: req.auth!.sub,
      action: 'MEETING_ATTENDANCE_LEAVE',
      targetType: 'Meeting',
      targetId: req.params.id,
      metadata: { at: leftTime.toISOString(), source: 'api-leave' },
    });
    res.json({ left: true });
  } catch (err) {
    next(err);
  }
});

meetingRouter.get('/:id/attendance', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const meeting = await prisma.meeting.findFirst({
      where: { OR: [{ id: req.params.id }, { code: req.params.id.toUpperCase() }] },
      include: {
        participants: {
          include: {
            user: {
              select: { id: true, email: true, role: true, profile: true },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!meeting) throw new AppError(404, 'MEETING_NOT_FOUND', 'Meeting not found.');

    const isModerator =
      meeting.hostId === req.auth!.sub ||
      ['PLATFORM_ADMIN', 'TEAM_ADMIN', 'MEETING_HOST'].includes(req.auth!.role);
    const isParticipant = meeting.participants.some((p) => p.userId === req.auth!.sub);
    if (!isModerator && !isParticipant) {
      throw new AppError(403, 'FORBIDDEN', 'Only meeting organizers or participants can view attendance.');
    }

    const logs = await prisma.auditLog.findMany({
      where: {
        targetType: 'Meeting',
        targetId: meeting.id,
        action: { in: ['MEETING_ATTENDANCE_JOIN', 'MEETING_ATTENDANCE_LEAVE'] },
      },
      orderBy: { createdAt: 'asc' },
    });

    const capturedAt = new Date();
    const activeSocketUserIds = new Set(getActiveMeetingUserIds(meeting.id));

    const logsByUser = new Map<string, typeof logs>();
    for (const entry of logs) {
      if (!entry.actorId) continue;
      const arr = logsByUser.get(entry.actorId) || [];
      arr.push(entry);
      logsByUser.set(entry.actorId, arr);
    }

    const records = meeting.participants.map((p) => {
      const userLogs = logsByUser.get(p.userId) || [];
      const sessions: Array<{ joinedAt: string; leftAt: string | null; durationSeconds: number }> = [];
      let openJoin: Date | null = null;

      for (const ev of userLogs) {
        if (ev.action === 'MEETING_ATTENDANCE_JOIN') {
          if (!openJoin) openJoin = ev.createdAt;
        } else if (ev.action === 'MEETING_ATTENDANCE_LEAVE') {
          if (openJoin) {
            const dur = Math.max(0, (ev.createdAt.getTime() - openJoin.getTime()) / 1000);
            sessions.push({
              joinedAt: openJoin.toISOString(),
              leftAt: ev.createdAt.toISOString(),
              durationSeconds: Math.round(dur),
            });
            openJoin = null;
          }
        }
      }

      const isCurrentlyPresent =
        meeting.status !== 'ENDED' &&
        meeting.status !== 'CANCELLED' &&
        (activeSocketUserIds.has(p.userId) ||
          (p.admissionStatus === 'ADMITTED' && !p.leftAt));

      if (openJoin) {
        const endPoint =
          isCurrentlyPresent ? capturedAt : p.leftAt || meeting.endedAt || capturedAt;
        const dur = Math.max(0, (endPoint.getTime() - openJoin.getTime()) / 1000);
        sessions.push({
          joinedAt: openJoin.toISOString(),
          leftAt: isCurrentlyPresent ? null : endPoint.toISOString(),
          durationSeconds: Math.round(dur),
        });
      } else if (sessions.length === 0 && p.joinedAt) {
        const endPoint = isCurrentlyPresent
          ? capturedAt
          : p.leftAt || meeting.endedAt || p.joinedAt;
        const dur = Math.max(0, (endPoint.getTime() - p.joinedAt.getTime()) / 1000);
        sessions.push({
          joinedAt: p.joinedAt.toISOString(),
          leftAt: isCurrentlyPresent ? null : endPoint.toISOString(),
          durationSeconds: Math.round(dur),
        });
      }

      const firstJoinedAt = sessions[0]?.joinedAt || p.joinedAt?.toISOString() || null;
      const lastSession = sessions[sessions.length - 1];
      const leftAt = isCurrentlyPresent
        ? null
        : lastSession?.leftAt || p.leftAt?.toISOString() || null;
      const totalSeconds = sessions.reduce((acc, s) => acc + s.durationSeconds, 0);

      let liveStatus: 'PRESENT' | 'LEFT' | 'WAITING' | 'REMOVED' | 'ABSENT' = 'ABSENT';
      if (isCurrentlyPresent) liveStatus = 'PRESENT';
      else if (p.admissionStatus === 'WAITING') liveStatus = 'WAITING';
      else if (p.admissionStatus === 'REMOVED' || p.admissionStatus === 'DENIED') {
        liveStatus = 'REMOVED';
      } else if (firstJoinedAt) {
        liveStatus = 'LEFT';
      }

      return {
        userId: p.userId,
        displayName: p.user.profile?.displayName || p.user.email,
        email: p.user.email,
        role: p.role,
        liveStatus,
        firstJoinedAt,
        leftAt,
        durationSeconds: totalSeconds,
        durationFormatted: formatDurationSeconds(totalSeconds),
        joinCount: sessions.length,
        sessions,
      };
    });

    const currentlyPresent = records.filter((r) => r.liveStatus === 'PRESENT').length;
    const leftCount = records.filter((r) => r.liveStatus === 'LEFT').length;
    const waitingCount = records.filter((r) => r.liveStatus === 'WAITING').length;
    const totalAttended = records.filter((r) => r.firstJoinedAt !== null).length;

    res.json({
      meeting: {
        id: meeting.id,
        code: meeting.code,
        title: meeting.title,
        status: meeting.status,
        startedAt: meeting.startedAt,
        endedAt: meeting.endedAt,
      },
      capturedAt: capturedAt.toISOString(),
      summary: {
        totalTracked: records.length,
        totalAttended,
        currentlyPresent,
        leftCount,
        waitingCount,
      },
      records,
    });
  } catch (err) {
    next(err);
  }
});
