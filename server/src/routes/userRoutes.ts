import { Router } from 'express';
import { z } from 'zod';
import { PresenceStatusSchema } from '@nexora/shared';
import { requireAuth } from '../middleware/auth.js';
import { getPrisma } from '../db/client.js';
import { AppError } from '../middleware/errorHandler.js';
import { formatSafeUser } from '../services/authService.js';

export const userRouter = Router();

userRouter.use(requireAuth);

userRouter.get('/contacts', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const users = await prisma.user.findMany({
      where: {
        status: 'ACTIVE',
        ...(q
          ? {
              OR: [
                { email: { contains: q, mode: 'insensitive' } },
                { profile: { displayName: { contains: q, mode: 'insensitive' } } },
                { profile: { title: { contains: q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        email: true,
        role: true,
        profile: true,
      },
      orderBy: { profile: { displayName: 'asc' } },
      take: 50,
    });
    res.json({ contacts: users });
  } catch (err) {
    next(err);
  }
});

userRouter.patch('/profile', async (req, res, next) => {
  try {
    const data = z
      .object({
        displayName: z.string().min(2).max(80).optional(),
        title: z.string().max(100).optional().nullable(),
        bio: z.string().max(500).optional().nullable(),
        timezone: z.string().max(60).optional(),
        avatarUrl: z.string().max(500).optional().nullable(),
        presenceStatus: PresenceStatusSchema.optional(),
        customStatus: z.string().max(120).optional().nullable(),
      })
      .parse(req.body);

    const prisma = getPrisma();
    await prisma.profile.update({
      where: { userId: req.auth!.sub },
      data: {
        ...data,
        lastSeenAt: new Date(),
      },
    });

    const user = await formatSafeUser(req.auth!.sub);
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

userRouter.patch('/preferences', async (req, res, next) => {
  try {
    const data = z
      .object({
        theme: z.enum(['dark', 'light']).optional(),
        themePreset: z
          .enum([
            'forest-emerald',
            'oceanic-emerald',
            'nordic-blue',
            'graphite-mint',
            'midnight-coral',
            'warm-sand',
          ])
          .optional(),
        reducedMotion: z.boolean().optional(),
        captionLanguage: z.string().max(20).optional(),
        translationLanguage: z.string().max(20).optional(),
        lowBandwidthDefault: z.boolean().optional(),
        onboardingCompleted: z.boolean().optional(),
        notificationPrefsJson: z.record(z.unknown()).optional(),
      })
      .parse(req.body);

    const prisma = getPrisma();
    const { themePreset, ...rest } = data;
    const existing = await prisma.userPreference.findUnique({
      where: { userId: req.auth!.sub },
    });

    const currentJson =
      existing?.notificationPrefsJson && typeof existing.notificationPrefsJson === 'object'
        ? (existing.notificationPrefsJson as Record<string, unknown>)
        : {};

    const mergedJson = {
      ...currentJson,
      ...(rest.notificationPrefsJson || {}),
      ...(themePreset ? { themePreset } : {}),
    };

    const prefs = await prisma.userPreference.update({
      where: { userId: req.auth!.sub },
      data: {
        ...rest,
        notificationPrefsJson: mergedJson as never,
      },
    });
    res.json({ preferences: prefs });
  } catch (err) {
    next(err);
  }
});

userRouter.get('/search', async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      res.json({ meetings: [], contacts: [], files: [], tasks: [], rooms: [] });
      return;
    }
    const prisma = getPrisma();
    const userId = req.auth!.sub;

    const [meetings, contacts, files, tasks, rooms] = await Promise.all([
      prisma.meeting.findMany({
        where: {
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { code: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: { id: true, code: true, title: true, status: true, scheduledAt: true },
        take: 6,
      }),
      prisma.user.findMany({
        where: {
          status: 'ACTIVE',
          OR: [
            { email: { contains: q, mode: 'insensitive' } },
            { profile: { displayName: { contains: q, mode: 'insensitive' } } },
          ],
        },
        select: { id: true, email: true, role: true, profile: true },
        take: 6,
      }),
      prisma.fileAsset.findMany({
        where: {
          originalName: { contains: q, mode: 'insensitive' },
          OR: [{ ownerId: userId }, { visibility: { not: 'PRIVATE' } }],
        },
        select: { id: true, originalName: true, mimeType: true, sizeBytes: true, createdAt: true },
        take: 6,
      }),
      prisma.task.findMany({
        where: {
          title: { contains: q, mode: 'insensitive' },
          OR: [{ creatorId: userId }, { assigneeId: userId }, { teamId: { not: null } }],
        },
        select: { id: true, title: true, status: true, priority: true },
        take: 6,
      }),
      prisma.team.findMany({
        where: { name: { contains: q, mode: 'insensitive' } },
        select: { id: true, name: true, description: true },
        take: 6,
      }),
    ]);

    res.json({ meetings, contacts, files, tasks, rooms });
  } catch (err) {
    next(err);
  }
});

userRouter.get('/:id', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const user = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: { id: true, email: true, role: true, profile: true },
    });
    if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
    res.json({ user });
  } catch (err) {
    next(err);
  }
});
