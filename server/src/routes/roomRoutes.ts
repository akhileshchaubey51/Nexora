import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { getPrisma } from '../db/client.js';
import { AppError } from '../middleware/errorHandler.js';

export const roomRouter = Router();
roomRouter.use(requireAuth);

roomRouter.get('/', async (_req, res, next) => {
  try {
    const prisma = getPrisma();
    const rooms = await prisma.team.findMany({
      include: {
        members: {
          include: { user: { select: { id: true, email: true, profile: true } } },
        },
        _count: {
          select: { members: true, files: true, tasks: true, whiteboards: true, meetings: true },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });
    res.json({ rooms });
  } catch (err) {
    next(err);
  }
});

roomRouter.post('/', async (req, res, next) => {
  try {
    const data = z
      .object({
        name: z.string().min(2).max(80),
        description: z.string().max(400).optional(),
        goal: z.string().max(300).optional(),
        isPrivate: z.boolean().default(false),
      })
      .parse(req.body);

    const prisma = getPrisma();
    let org = await prisma.organization.findFirst({ orderBy: { createdAt: 'asc' } });
    if (!org) {
      org = await prisma.organization.create({
        data: {
          name: 'NEXORA Workspace',
          slug: 'nexora-workspace',
          ownerId: req.auth!.sub,
        },
      });
    }

    const room = await prisma.team.create({
      data: {
        organizationId: org.id,
        name: data.name,
        description: data.description ?? null,
        goal: data.goal ?? null,
        isPrivate: data.isPrivate,
        createdById: req.auth!.sub,
        members: {
          create: { userId: req.auth!.sub, role: 'OWNER' },
        },
        channels: {
          create: {
            type: 'TEAM',
            name: `#${data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
            createdById: req.auth!.sub,
            members: { create: { userId: req.auth!.sub } },
          },
        },
        whiteboards: {
          create: {
            title: `${data.name} Focus Board`,
            ownerId: req.auth!.sub,
          },
        },
      },
      include: {
        _count: {
          select: { members: true, files: true, tasks: true, whiteboards: true, meetings: true },
        },
      },
    });
    res.status(201).json({ room });
  } catch (err) {
    next(err);
  }
});

roomRouter.get('/:id', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const room = await prisma.team.findUnique({
      where: { id: req.params.id },
      include: {
        members: {
          include: { user: { select: { id: true, email: true, role: true, profile: true } } },
        },
        channels: { select: { id: true, name: true, type: true } },
        files: {
          include: { owner: { select: { id: true, profile: true } } },
          orderBy: { createdAt: 'desc' },
        },
        tasks: {
          include: { assignee: { select: { id: true, profile: true } } },
          orderBy: { createdAt: 'desc' },
        },
        whiteboards: { orderBy: { updatedAt: 'desc' } },
        meetings: { orderBy: { createdAt: 'desc' }, take: 10 },
      },
    });
    if (!room) throw new AppError(404, 'ROOM_NOT_FOUND', 'Focus room not found.');
    res.json({ room });
  } catch (err) {
    next(err);
  }
});

roomRouter.post('/:id/join', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const room = await prisma.team.findUnique({
      where: { id: req.params.id },
      include: { channels: true },
    });
    if (!room) throw new AppError(404, 'ROOM_NOT_FOUND', 'Focus room not found.');

    await prisma.teamMember.upsert({
      where: { teamId_userId: { teamId: room.id, userId: req.auth!.sub } },
      update: {},
      create: { teamId: room.id, userId: req.auth!.sub, role: 'MEMBER' },
    });

    if (room.channels[0]) {
      await prisma.channelMember.upsert({
        where: { channelId_userId: { channelId: room.channels[0].id, userId: req.auth!.sub } },
        update: {},
        create: { channelId: room.channels[0].id, userId: req.auth!.sub },
      });
    }

    res.json({ joined: true });
  } catch (err) {
    next(err);
  }
});
