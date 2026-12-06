import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { getPrisma } from '../db/client.js';

export const dashboardRouter = Router();

dashboardRouter.use(requireAuth);

dashboardRouter.get('/', async (req, res, next) => {
  try {
    const prisma = getPrisma();
    const userId = req.auth!.sub;
    const now = new Date();

    const [
      upcomingMeetings,
      recentMeetings,
      activeRooms,
      channels,
      pendingTasks,
      completedTasksCount,
      totalTasksCount,
      recentSummaries,
      quickContacts,
      recentFiles,
      unreadNotifications,
    ] = await Promise.all([
      prisma.meeting.findMany({
        where: {
          status: { in: ['SCHEDULED', 'LIVE'] },
        },
        include: {
          host: { select: { id: true, email: true, profile: true } },
          _count: { select: { participants: true } },
        },
        orderBy: [{ status: 'asc' }, { scheduledAt: 'asc' }, { createdAt: 'desc' }],
        take: 5,
      }),
      prisma.meeting.findMany({
        where: { status: 'ENDED' },
        include: {
          host: { select: { id: true, profile: true } },
          summary: { select: { id: true, summaryText: true, generatedAt: true } },
          _count: { select: { participants: true } },
        },
        orderBy: { endedAt: 'desc' },
        take: 5,
      }),
      prisma.team.findMany({
        include: {
          _count: { select: { members: true, tasks: true, files: true, meetings: true } },
        },
        orderBy: { updatedAt: 'desc' },
        take: 4,
      }),
      prisma.channel.findMany({
        where: { members: { some: { userId } } },
        include: {
          members: {
            include: { user: { select: { id: true, profile: true } } },
          },
          messages: {
            where: { deletedAt: null },
            orderBy: { createdAt: 'desc' },
            take: 1,
            include: { sender: { select: { id: true, profile: true } } },
          },
        },
        orderBy: { updatedAt: 'desc' },
        take: 5,
      }),
      prisma.task.findMany({
        where: {
          status: { not: 'DONE' },
          OR: [{ assigneeId: userId }, { creatorId: userId }],
        },
        include: {
          project: { select: { id: true, name: true, color: true } },
          assignee: { select: { id: true, profile: true } },
        },
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
        take: 6,
      }),
      prisma.task.count({
        where: { status: 'DONE', OR: [{ assigneeId: userId }, { creatorId: userId }] },
      }),
      prisma.task.count({
        where: { OR: [{ assigneeId: userId }, { creatorId: userId }] },
      }),
      prisma.meetingSummary.findMany({
        include: { meeting: { select: { id: true, title: true, code: true, endedAt: true } } },
        orderBy: { generatedAt: 'desc' },
        take: 3,
      }),
      prisma.user.findMany({
        where: { status: 'ACTIVE', id: { not: userId } },
        select: { id: true, email: true, role: true, profile: true },
        take: 6,
      }),
      prisma.fileAsset.findMany({
        where: { OR: [{ ownerId: userId }, { visibility: { not: 'PRIVATE' } }] },
        include: { owner: { select: { id: true, profile: true } } },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
      prisma.notification.count({
        where: { userId, isRead: false },
      }),
    ]);

    // Calculate unread messages across user's channels using real lastReadAt timestamps
    let unreadMessagesCount = 0;
    const recentConversations = await Promise.all(
      channels.map(async (ch) => {
        const membership = ch.members.find((m) => m.userId === userId);
        const unread = await prisma.message.count({
          where: {
            channelId: ch.id,
            deletedAt: null,
            senderId: { not: userId },
            ...(membership?.lastReadAt ? { createdAt: { gt: membership.lastReadAt } } : {}),
          },
        });
        unreadMessagesCount += unread;
        return {
          id: ch.id,
          type: ch.type,
          name:
            ch.name ||
            ch.members
              .filter((m) => m.userId !== userId)
              .map((m) => m.user.profile?.displayName || 'Member')
              .join(', ') ||
            'Direct Thread',
          unreadCount: unread,
          lastMessage: ch.messages[0] || null,
        };
      })
    );

    // Real transparent productivity metrics derived solely from DB records
    const taskCompletionRate =
      totalTasksCount > 0 ? Math.round((completedTasksCount / totalTasksCount) * 100) : 0;

    const totalMeetingsThisWeek = await prisma.meeting.count({
      where: { createdAt: { gte: new Date(now.getTime() - 7 * 86400 * 1000) } },
    });

    const totalFilesCount = await prisma.fileAsset.count({
      where: { OR: [{ ownerId: userId }, { visibility: { not: 'PRIVATE' } }] },
    });

    res.json({
      stats: {
        upcomingMeetingsCount: upcomingMeetings.length,
        unreadMessagesCount,
        unreadNotifications,
        pendingTasksCount: pendingTasks.length,
        completedTasksCount,
        totalTasksCount,
        taskCompletionRate,
        totalMeetingsThisWeek,
        totalFilesCount,
      },
      upcomingMeetings,
      recentMeetings,
      activeRooms,
      recentConversations,
      pendingTasks,
      aiInsights: recentSummaries,
      quickContacts,
      recentFiles,
    });
  } catch (err) {
    next(err);
  }
});
