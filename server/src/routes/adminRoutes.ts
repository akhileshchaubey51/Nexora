import os from 'node:os';
import { Router } from 'express';
import { z } from 'zod';
import { AccountStatusSchema, UserRoleSchema } from '@nexora/shared';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { getPrisma } from '../db/client.js';
import { AppError } from '../middleware/errorHandler.js';
import { recordAuditLog } from '../services/auditService.js';
import { isAiConfigured, isLiveKitConfigured } from '../config/env.js';

export const adminRouter = Router();
adminRouter.use(requireAuth, requireRole('PLATFORM_ADMIN'));

adminRouter.get('/overview', async (_req, res, next) => {
  try {
    const prisma = getPrisma();
    const [
      totalUsers,
      activeUsers,
      suspendedUsers,
      totalMeetings,
      liveMeetings,
      endedMeetings,
      totalRooms,
      totalMessages,
      totalFiles,
      storageAgg,
      recentMeetingsDurations,
      recentAuditLogs,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.profile.count({ where: { presenceStatus: { not: 'OFFLINE' } } }),
      prisma.user.count({ where: { status: 'SUSPENDED' } }),
      prisma.meeting.count(),
      prisma.meeting.count({ where: { status: 'LIVE' } }),
      prisma.meeting.count({ where: { status: 'ENDED' } }),
      prisma.team.count(),
      prisma.message.count({ where: { deletedAt: null } }),
      prisma.fileAsset.count(),
      prisma.fileAsset.aggregate({ _sum: { sizeBytes: true } }),
      prisma.meeting.findMany({
        where: { startedAt: { not: null }, endedAt: { not: null } },
        select: { startedAt: true, endedAt: true },
        take: 100,
      }),
      prisma.auditLog.findMany({
        include: { actor: { select: { id: true, email: true, profile: true } } },
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
    ]);

    const avgMeetingMinutes =
      recentMeetingsDurations.length > 0
        ? Math.round(
            recentMeetingsDurations.reduce((acc, m) => {
              const diff = (m.endedAt!.getTime() - m.startedAt!.getTime()) / 60000;
              return acc + Math.max(0, diff);
            }, 0) / recentMeetingsDurations.length
          )
        : 0;

    res.json({
      metrics: {
        totalUsers,
        activeUsers,
        suspendedUsers,
        totalMeetings,
        liveMeetings,
        endedMeetings,
        avgMeetingMinutes,
        totalRooms,
        totalMessages,
        totalFiles,
        storageBytes: storageAgg._sum.sizeBytes || 0,
      },
      health: {
        status: 'healthy',
        uptimeSeconds: Math.round(process.uptime()),
        nodeVersion: process.version,
        memoryRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
        cpuLoad1m: os.loadavg()[0]?.toFixed(2) ?? '0.00',
        services: {
          database: 'connected',
          realtimeSocket: 'active',
          mediaTransport: isLiveKitConfigured() ? 'livekit-sfu' : 'webrtc-mesh',
          aiAssistant: isAiConfigured() ? 'configured' : 'unconfigured',
        },
      },
      auditLogs: recentAuditLogs,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/users', async (_req, res, next) => {
  try {
    const prisma = getPrisma();
    const users = await prisma.user.findMany({
      select: {
        id: true,
        email: true,
        role: true,
        status: true,
        emailVerified: true,
        createdAt: true,
        profile: true,
        _count: { select: { sessions: true, hostedMeetings: true, messages: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ users });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/users/:id', async (req, res, next) => {
  try {
    const data = z
      .object({
        role: UserRoleSchema.optional(),
        status: AccountStatusSchema.optional(),
      })
      .parse(req.body);

    if (req.params.id === req.auth!.sub && data.status === 'SUSPENDED') {
      throw new AppError(400, 'CANNOT_SUSPEND_SELF', 'You cannot suspend your own admin account.');
    }

    const prisma = getPrisma();
    const updated = await prisma.user.update({
      where: { id: req.params.id },
      data,
      select: {
        id: true,
        email: true,
        role: true,
        status: true,
        profile: true,
      },
    });

    if (data.status === 'SUSPENDED') {
      await prisma.session.updateMany({
        where: { userId: req.params.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    await recordAuditLog({
      actorId: req.auth!.sub,
      action: 'ADMIN_USER_UPDATE',
      targetType: 'User',
      targetId: req.params.id,
      ipAddress: req.ip,
      metadata: data,
    });

    res.json({ user: updated });
  } catch (err) {
    next(err);
  }
});
