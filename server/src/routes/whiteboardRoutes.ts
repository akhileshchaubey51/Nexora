import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { requireAuth } from '../middleware/auth.js';
import { getPrisma } from '../db/client.js';
import { AppError } from '../middleware/errorHandler.js';

export const whiteboardRouter = Router();
whiteboardRouter.use(requireAuth);

whiteboardRouter.get('/', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const meetingId = typeof req.query.meetingId === 'string' ? req.query.meetingId : undefined;
    const boards = await prisma.whiteboard.findMany({
      where: meetingId ? { meetingId } : undefined,
      include: {
        owner: { select: { id: true, profile: true } },
        team: { select: { id: true, name: true } },
        meeting: { select: { id: true, title: true, code: true } },
        _count: { select: { objects: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });
    res.json({ boards });
  } catch (err) {
    next(err);
  }
});

whiteboardRouter.get('/meeting/:meetingId', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const meeting = await prisma.meeting.findUnique({ where: { id: req.params.meetingId } });
    if (!meeting) throw new AppError(404, 'MEETING_NOT_FOUND', 'Meeting not found.');

    let board = await prisma.whiteboard.findFirst({
      where: { meetingId: meeting.id },
      include: {
        owner: { select: { id: true, profile: true } },
        objects: { orderBy: [{ zIndex: 'asc' }, { createdAt: 'asc' }] },
      },
      orderBy: { createdAt: 'asc' },
    });

    if (!board) {
      board = await prisma.whiteboard.create({
        data: {
          title: `${meeting.title} Whiteboard`,
          ownerId: meeting.hostId,
          meetingId: meeting.id,
          teamId: meeting.teamId ?? null,
          permissionMode: 'EDIT_ALL',
        },
        include: {
          owner: { select: { id: true, profile: true } },
          objects: { orderBy: [{ zIndex: 'asc' }, { createdAt: 'asc' }] },
        },
      });
    }

    res.json({ board });
  } catch (err) {
    next(err);
  }
});

whiteboardRouter.post('/', async (req, res, next) => {
  try {
    const data = z
      .object({
        title: z.string().min(2).max(100),
        teamId: z.string().optional().nullable(),
        meetingId: z.string().optional().nullable(),
        permissionMode: z.enum(['EDIT_ALL', 'VIEW_ONLY']).default('EDIT_ALL'),
      })
      .parse(req.body);
    const prisma = getPrisma();
    const board = await prisma.whiteboard.create({
      data: {
        title: data.title,
        ownerId: req.auth!.sub,
        teamId: data.teamId ?? null,
        meetingId: data.meetingId ?? null,
        permissionMode: data.permissionMode,
      },
    });
    res.status(201).json({ board });
  } catch (err) {
    next(err);
  }
});

whiteboardRouter.get('/:id', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const board = await prisma.whiteboard.findUnique({
      where: { id: req.params.id },
      include: {
        owner: { select: { id: true, profile: true } },
        objects: {
          orderBy: [{ zIndex: 'asc' }, { createdAt: 'asc' }],
        },
      },
    });
    if (!board) throw new AppError(404, 'BOARD_NOT_FOUND', 'Whiteboard not found.');
    res.json({ board });
  } catch (err) {
    next(err);
  }
});

whiteboardRouter.patch('/:id', async (req, res, next) => {
  try {
    const data = z
      .object({
        title: z.string().min(2).max(100).optional(),
        permissionMode: z.enum(['EDIT_ALL', 'VIEW_ONLY']).optional(),
      })
      .parse(req.body);
    const prisma = getPrisma();
    const board = await prisma.whiteboard.findUnique({ where: { id: req.params.id } });
    if (!board) throw new AppError(404, 'BOARD_NOT_FOUND', 'Whiteboard not found.');

    const isAdmin = ['TEAM_ADMIN', 'PLATFORM_ADMIN'].includes(req.auth!.role);
    if (board.ownerId !== req.auth!.sub && !isAdmin) {
      throw new AppError(403, 'FORBIDDEN', 'Only the board owner or an admin can update permissions.');
    }

    const updated = await prisma.whiteboard.update({
      where: { id: board.id },
      data,
    });
    res.json({ board: updated });
  } catch (err) {
    next(err);
  }
});

whiteboardRouter.post('/:id/objects', async (req, res, next) => {
  try {
    const data = z
      .object({
        id: z.string().optional(),
        type: z.enum(['stroke', 'rect', 'circle', 'line', 'arrow', 'text', 'sticky', 'file', 'bg']),
        payload: z.record(z.unknown()),
        zIndex: z.number().int().default(0),
      })
      .parse(req.body);

    const prisma = getPrisma();
    const board = await prisma.whiteboard.findUnique({ where: { id: req.params.id } });
    if (!board) throw new AppError(404, 'BOARD_NOT_FOUND', 'Whiteboard not found.');

    if (board.permissionMode === 'VIEW_ONLY' && board.ownerId !== req.auth!.sub) {
      throw new AppError(403, 'BOARD_READ_ONLY', 'This whiteboard is currently view-only.');
    }

    const obj = data.id
      ? await prisma.whiteboardObject.upsert({
          where: { id: data.id },
          update: {
            payloadJson: data.payload as Prisma.InputJsonValue,
            zIndex: data.zIndex,
          },
          create: {
            id: data.id,
            whiteboardId: board.id,
            type: data.type,
            payloadJson: data.payload as Prisma.InputJsonValue,
            zIndex: data.zIndex,
            createdById: req.auth!.sub,
          },
        })
      : await prisma.whiteboardObject.create({
          data: {
            whiteboardId: board.id,
            type: data.type,
            payloadJson: data.payload as Prisma.InputJsonValue,
            zIndex: data.zIndex,
            createdById: req.auth!.sub,
          },
        });

    await prisma.whiteboard.update({
      where: { id: board.id },
      data: { version: { increment: 1 } },
    });

    res.status(201).json({ object: obj });
  } catch (err) {
    next(err);
  }
});

whiteboardRouter.post('/:id/objects/:objectId/vote', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const obj = await prisma.whiteboardObject.update({
      where: { id: req.params.objectId },
      data: { votesCount: { increment: 1 } },
    });
    res.json({ object: obj });
  } catch (err) {
    next(err);
  }
});

whiteboardRouter.patch('/:id/objects/:objectId', async (req, res, next) => {
  try {
    const data = z
      .object({
        payload: z.record(z.unknown()),
        zIndex: z.number().int().optional(),
      })
      .parse(req.body);

    const prisma = getPrisma();
    const board = await prisma.whiteboard.findUnique({ where: { id: req.params.id } });
    if (!board) throw new AppError(404, 'BOARD_NOT_FOUND', 'Whiteboard not found.');
    if (board.permissionMode === 'VIEW_ONLY' && board.ownerId !== req.auth!.sub) {
      throw new AppError(403, 'BOARD_READ_ONLY', 'This whiteboard is currently view-only.');
    }

    const existing = await prisma.whiteboardObject.findFirst({
      where: { id: req.params.objectId, whiteboardId: board.id },
    });
    if (!existing) throw new AppError(404, 'OBJECT_NOT_FOUND', 'Whiteboard object not found.');

    const mergedPayload = {
      ...(existing.payloadJson as Record<string, unknown>),
      ...data.payload,
    };

    const obj = await prisma.whiteboardObject.update({
      where: { id: existing.id },
      data: {
        payloadJson: mergedPayload as Prisma.InputJsonValue,
        ...(data.zIndex !== undefined ? { zIndex: data.zIndex } : {}),
      },
    });

    await prisma.whiteboard.update({
      where: { id: board.id },
      data: { version: { increment: 1 } },
    });

    res.json({ object: obj });
  } catch (err) {
    next(err);
  }
});

whiteboardRouter.delete('/:id/objects/:objectId', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    await prisma.whiteboardObject.deleteMany({
      where: { id: req.params.objectId, whiteboardId: req.params.id },
    });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

whiteboardRouter.post('/:id/clear', async (req, res, next) => {
  try {
    const body = z
      .object({
        scope: z.enum(['all', 'ink']).default('all'),
      })
      .optional()
      .parse(req.body);
    const scope = body?.scope ?? 'all';

    const prisma = getPrisma();
    const board = await prisma.whiteboard.findUnique({ where: { id: req.params.id } });
    if (!board) throw new AppError(404, 'BOARD_NOT_FOUND', 'Whiteboard not found.');
    if (board.permissionMode === 'VIEW_ONLY' && board.ownerId !== req.auth!.sub) {
      throw new AppError(403, 'BOARD_READ_ONLY', 'Cannot clear a read-only board.');
    }

    if (scope === 'ink') {
      await prisma.whiteboardObject.deleteMany({
        where: {
          whiteboardId: board.id,
          type: { in: ['stroke', 'rect', 'circle', 'line', 'arrow', 'text'] },
        },
      });
    } else {
      await prisma.whiteboardObject.deleteMany({ where: { whiteboardId: board.id } });
    }
    await prisma.whiteboard.update({
      where: { id: board.id },
      data: { version: { increment: 1 } },
    });
    res.json({ cleared: true, scope });
  } catch (err) {
    next(err);
  }
});
