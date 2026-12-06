import { Router } from 'express';
import { z } from 'zod';
import { CreateTaskSchema, TaskPrioritySchema, TaskStatusSchema } from '@nexora/shared';
import { requireAuth } from '../middleware/auth.js';
import { getPrisma } from '../db/client.js';
import { AppError } from '../middleware/errorHandler.js';
import { createNotification } from '../services/notificationService.js';

export const taskRouter = Router();
taskRouter.use(requireAuth);

taskRouter.get('/projects', async (_req, res, next) => {
  try {
    const prisma = getPrisma();
    const projects = await prisma.project.findMany({
      include: { _count: { select: { tasks: true } } },
      orderBy: { createdAt: 'asc' },
    });
    res.json({ projects });
  } catch (err) {
    next(err);
  }
});

taskRouter.post('/projects', async (req, res, next) => {
  try {
    const data = z
      .object({
        name: z.string().min(2).max(80),
        description: z.string().max(400).optional(),
        teamId: z.string().optional().nullable(),
        color: z.string().max(20).default('#7965FF'),
      })
      .parse(req.body);
    const prisma = getPrisma();
    const project = await prisma.project.create({ data });
    res.status(201).json({ project });
  } catch (err) {
    next(err);
  }
});

taskRouter.get('/', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const teamId = typeof req.query.teamId === 'string' ? req.query.teamId : undefined;
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;

    const tasks = await prisma.task.findMany({
      where: {
        ...(teamId ? { teamId } : {}),
        ...(projectId ? { projectId } : {}),
      },
      include: {
        project: { select: { id: true, name: true, color: true } },
        team: { select: { id: true, name: true } },
        meeting: { select: { id: true, title: true, code: true } },
        assignee: { select: { id: true, email: true, profile: true } },
        creator: { select: { id: true, profile: true } },
        comments: {
          include: { author: { select: { id: true, profile: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: [{ position: 'asc' }, { createdAt: 'desc' }],
    });
    res.json({ tasks });
  } catch (err) {
    next(err);
  }
});

taskRouter.post('/', async (req, res, next) => {
  try {
    const data = CreateTaskSchema.parse(req.body);
    const prisma = getPrisma();
    const task = await prisma.task.create({
      data: {
        title: data.title,
        description: data.description ?? null,
        priority: data.priority,
        status: data.status,
        dueDate: data.dueDate ? new Date(data.dueDate) : null,
        projectId: data.projectId ?? null,
        teamId: data.teamId ?? null,
        meetingId: data.meetingId ?? null,
        assigneeId: data.assigneeId ?? null,
        creatorId: req.auth!.sub,
      },
      include: {
        project: { select: { id: true, name: true, color: true } },
        assignee: { select: { id: true, email: true, profile: true } },
        creator: { select: { id: true, profile: true } },
        comments: true,
      },
    });

    if (data.assigneeId && data.assigneeId !== req.auth!.sub) {
      await createNotification({
        userId: data.assigneeId,
        type: 'TASK_ASSIGNED',
        title: 'New task assigned to you',
        body: task.title,
        link: '/tasks',
        metadata: { taskId: task.id },
      });
    }

    res.status(201).json({ task });
  } catch (err) {
    next(err);
  }
});

taskRouter.patch('/:id', async (req, res, next) => {
  try {
    const data = z
      .object({
        title: z.string().min(1).max(200).optional(),
        description: z.string().max(2000).optional().nullable(),
        status: TaskStatusSchema.optional(),
        priority: TaskPrioritySchema.optional(),
        dueDate: z.string().datetime().optional().nullable(),
        assigneeId: z.string().optional().nullable(),
        projectId: z.string().optional().nullable(),
        position: z.number().int().optional(),
      })
      .parse(req.body);

    const prisma = getPrisma();
    const existing = await prisma.task.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found.');

    const updated = await prisma.task.update({
      where: { id: req.params.id },
      data: {
        ...data,
        ...(data.dueDate !== undefined
          ? { dueDate: data.dueDate ? new Date(data.dueDate) : null }
          : {}),
      },
      include: {
        project: { select: { id: true, name: true, color: true } },
        assignee: { select: { id: true, email: true, profile: true } },
        creator: { select: { id: true, profile: true } },
        comments: {
          include: { author: { select: { id: true, profile: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (
      data.assigneeId &&
      data.assigneeId !== existing.assigneeId &&
      data.assigneeId !== req.auth!.sub
    ) {
      await createNotification({
        userId: data.assigneeId,
        type: 'TASK_ASSIGNED',
        title: 'Task assigned to you',
        body: updated.title,
        link: '/tasks',
        metadata: { taskId: updated.id },
      });
    }

    res.json({ task: updated });
  } catch (err) {
    next(err);
  }
});

taskRouter.post('/:id/comments', async (req, res, next) => {
  try {
    const { content } = z.object({ content: z.string().min(1).max(1500) }).parse(req.body);
    const prisma = getPrisma();
    const comment = await prisma.taskComment.create({
      data: {
        taskId: req.params.id,
        authorId: req.auth!.sub,
        content,
      },
      include: { author: { select: { id: true, profile: true } } },
    });
    res.status(201).json({ comment });
  } catch (err) {
    next(err);
  }
});

taskRouter.delete('/:id', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const task = await prisma.task.findUnique({ where: { id: req.params.id } });
    if (!task) throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found.');

    const isPrivileged = ['TEAM_ADMIN', 'PLATFORM_ADMIN'].includes(req.auth!.role);
    if (task.creatorId !== req.auth!.sub && !isPrivileged) {
      throw new AppError(403, 'FORBIDDEN', 'Only the creator or an administrator can delete this task.');
    }

    await prisma.task.delete({ where: { id: req.params.id } });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});
