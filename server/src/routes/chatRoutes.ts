import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { getPrisma } from '../db/client.js';
import { AppError } from '../middleware/errorHandler.js';
import { createNotification } from '../services/notificationService.js';

type ChannelBroadcaster = (channelId: string, event: string, payload: unknown) => void;
let broadcastToChannel: ChannelBroadcaster | null = null;

export function registerChatBroadcaster(fn: ChannelBroadcaster) {
  broadcastToChannel = fn;
}

export const chatRouter = Router();
chatRouter.use(requireAuth);

chatRouter.get('/channels', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const userId = req.auth!.sub;
    const channels = await prisma.channel.findMany({
      where: { members: { some: { userId } } },
      include: {
        team: { select: { id: true, name: true } },
        meeting: { select: { id: true, title: true, code: true } },
        members: {
          include: { user: { select: { id: true, email: true, profile: true } } },
        },
        messages: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: { sender: { select: { id: true, profile: true } } },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    const formatted = await Promise.all(
      channels.map(async (ch) => {
        const me = ch.members.find((m) => m.userId === userId);
        const unreadCount = await prisma.message.count({
          where: {
            channelId: ch.id,
            deletedAt: null,
            senderId: { not: userId },
            ...(me?.lastReadAt ? { createdAt: { gt: me.lastReadAt } } : {}),
          },
        });
        return { ...ch, unreadCount };
      })
    );

    res.json({ channels: formatted });
  } catch (err) {
    next(err);
  }
});

chatRouter.post('/channels', async (req, res, next) => {
  try {
    const data = z
      .object({
        type: z.enum(['DIRECT', 'GROUP', 'TEAM']),
        name: z.string().max(80).optional(),
        memberIds: z.array(z.string()).min(1),
      })
      .parse(req.body);

    const prisma = getPrisma();
    const userId = req.auth!.sub;
    const uniqueMembers = Array.from(new Set([userId, ...data.memberIds]));

    if (data.type === 'DIRECT' && uniqueMembers.length === 2) {
      const otherId = uniqueMembers.find((id) => id !== userId)!;
      const existingDm = await prisma.channel.findFirst({
        where: {
          type: 'DIRECT',
          AND: [
            { members: { some: { userId } } },
            { members: { some: { userId: otherId } } },
          ],
        },
        include: {
          members: { include: { user: { select: { id: true, email: true, profile: true } } } },
        },
      });
      if (existingDm) {
        res.json({ channel: existingDm });
        return;
      }
    }

    const channel = await prisma.channel.create({
      data: {
        type: data.type,
        name: data.name ?? null,
        createdById: userId,
        members: {
          create: uniqueMembers.map((id) => ({ userId: id })),
        },
      },
      include: {
        members: { include: { user: { select: { id: true, email: true, profile: true } } } },
      },
    });

    res.status(201).json({ channel });
  } catch (err) {
    next(err);
  }
});

chatRouter.get('/channels/:id/messages', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const userId = req.auth!.sub;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    const membership = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId: req.params.id, userId } },
      include: {
        channel: {
          include: {
            meeting: { include: { settings: true } },
          },
        },
      },
    });
    if (!membership) {
      throw new AppError(403, 'FORBIDDEN', 'You are not a member of this channel.');
    }

    const meeting = membership.channel.meeting;
    if (meeting && meeting.settings && !meeting.settings.allowChat) {
      const isModerator =
        meeting.hostId === userId ||
        ['PLATFORM_ADMIN', 'TEAM_ADMIN', 'MEETING_HOST'].includes(req.auth!.role);
      if (!isModerator) {
        throw new AppError(
          403,
          'CHAT_LOCKED',
          'Meeting chat is currently locked by the Host or Team Leader.'
        );
      }
    }

    const messages = await prisma.message.findMany({
      where: {
        channelId: req.params.id,
        deletedAt: null,
        ...(q ? { content: { contains: q, mode: 'insensitive' } } : {}),
      },
      include: {
        sender: { select: { id: true, email: true, profile: true } },
        parent: {
          select: {
            id: true,
            content: true,
            sender: { select: { id: true, profile: true } },
          },
        },
        reactions: {
          include: { user: { select: { id: true, profile: true } } },
        },
        attachments: {
          include: { file: true },
        },
      },
      orderBy: { createdAt: 'asc' },
      take: 150,
    });

    await prisma.channelMember.update({
      where: { channelId_userId: { channelId: req.params.id, userId } },
      data: { lastReadAt: new Date() },
    });

    res.json({ messages });
  } catch (err) {
    next(err);
  }
});

chatRouter.post('/channels/:id/messages', async (req, res, next) => {
  try {
    const data = z
      .object({
        content: z.string().min(1).max(4000),
        parentId: z.string().optional().nullable(),
        fileIds: z.array(z.string()).optional(),
      })
      .parse(req.body);

    const prisma = getPrisma();
    const userId = req.auth!.sub;

    const membership = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId: req.params.id, userId } },
      include: {
        channel: {
          include: {
            meeting: { include: { settings: true } },
          },
        },
      },
    });
    if (!membership) {
      throw new AppError(403, 'FORBIDDEN', 'You are not a member of this channel.');
    }

    const meeting = membership.channel.meeting;
    if (meeting && meeting.settings && !meeting.settings.allowChat) {
      const isModerator =
        meeting.hostId === userId ||
        ['PLATFORM_ADMIN', 'TEAM_ADMIN', 'MEETING_HOST'].includes(req.auth!.role);
      if (!isModerator) {
        throw new AppError(
          403,
          'CHAT_LOCKED',
          'Meeting chat is currently locked by the Host or Team Leader.'
        );
      }
    }

    const message = await prisma.message.create({
      data: {
        channelId: req.params.id,
        senderId: userId,
        parentId: data.parentId ?? null,
        content: data.content,
        ...(data.fileIds?.length
          ? {
              attachments: {
                create: data.fileIds.map((fileId) => ({ fileId })),
              },
            }
          : {}),
      },
      include: {
        sender: { select: { id: true, email: true, profile: true } },
        parent: {
          select: {
            id: true,
            content: true,
            sender: { select: { id: true, profile: true } },
          },
        },
        reactions: true,
        attachments: { include: { file: true } },
      },
    });

    await prisma.channel.update({
      where: { id: req.params.id },
      data: { updatedAt: new Date() },
    });

    if (broadcastToChannel) {
      broadcastToChannel(req.params.id, 'chat:message', message);
    }

    // Notify other channel members
    const others = await prisma.channelMember.findMany({
      where: { channelId: req.params.id, userId: { not: userId }, muted: false },
    });
    for (const member of others.slice(0, 10)) {
      await createNotification({
        userId: member.userId,
        type: 'MESSAGE',
        title: `New message from ${message.sender.profile?.displayName || 'Teammate'}`,
        body: data.content.slice(0, 100),
        link: `/messages?channel=${req.params.id}`,
        metadata: { channelId: req.params.id, messageId: message.id },
      });
    }

    res.status(201).json({ message });
  } catch (err) {
    next(err);
  }
});

chatRouter.patch('/messages/:id', async (req, res, next) => {
  try {
    const data = z
      .object({
        content: z.string().min(1).max(4000).optional(),
        isPinned: z.boolean().optional(),
      })
      .parse(req.body);

    const prisma = getPrisma();
    const msg = await prisma.message.findUnique({ where: { id: req.params.id } });
    if (!msg) throw new AppError(404, 'MESSAGE_NOT_FOUND', 'Message not found.');

    if (data.content && msg.senderId !== req.auth!.sub) {
      throw new AppError(403, 'FORBIDDEN', 'You can only edit your own messages.');
    }

    const updated = await prisma.message.update({
      where: { id: req.params.id },
      data: {
        ...(data.content ? { content: data.content, editedAt: new Date() } : {}),
        ...(data.isPinned !== undefined ? { isPinned: data.isPinned } : {}),
      },
      include: {
        sender: { select: { id: true, email: true, profile: true } },
        reactions: { include: { user: { select: { id: true, profile: true } } } },
        attachments: { include: { file: true } },
      },
    });

    if (broadcastToChannel) {
      broadcastToChannel(msg.channelId, 'chat:message-updated', updated);
    }

    res.json({ message: updated });
  } catch (err) {
    next(err);
  }
});

chatRouter.delete('/messages/:id', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const msg = await prisma.message.findUnique({ where: { id: req.params.id } });
    if (!msg) throw new AppError(404, 'MESSAGE_NOT_FOUND', 'Message not found.');

    const isAdmin = ['TEAM_ADMIN', 'PLATFORM_ADMIN'].includes(req.auth!.role);
    if (msg.senderId !== req.auth!.sub && !isAdmin) {
      throw new AppError(403, 'FORBIDDEN', 'Only the sender or an admin can delete this message.');
    }

    await prisma.message.update({
      where: { id: req.params.id },
      data: { deletedAt: new Date() },
    });

    if (broadcastToChannel) {
      broadcastToChannel(msg.channelId, 'chat:message-deleted', {
        id: msg.id,
        channelId: msg.channelId,
      });
    }

    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

chatRouter.post('/messages/:id/reactions', async (req, res, next) => {
  try {
    const { emoji } = z.object({ emoji: z.string().min(1).max(16) }).parse(req.body);
    const prisma = getPrisma();
    const msg = await prisma.message.findUnique({ where: { id: req.params.id } });
    if (!msg) throw new AppError(404, 'MESSAGE_NOT_FOUND', 'Message not found.');

    const existing = await prisma.messageReaction.findUnique({
      where: {
        messageId_userId_emoji: {
          messageId: msg.id,
          userId: req.auth!.sub,
          emoji,
        },
      },
    });

    if (existing) {
      await prisma.messageReaction.delete({ where: { id: existing.id } });
    } else {
      await prisma.messageReaction.create({
        data: { messageId: msg.id, userId: req.auth!.sub, emoji },
      });
    }

    const reactions = await prisma.messageReaction.findMany({
      where: { messageId: msg.id },
      include: { user: { select: { id: true, profile: true } } },
    });

    if (broadcastToChannel) {
      broadcastToChannel(msg.channelId, 'chat:reactions-updated', {
        messageId: msg.id,
        reactions,
      });
    }

    res.json({ reactions });
  } catch (err) {
    next(err);
  }
});
