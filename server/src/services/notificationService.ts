import type { NotificationType, Prisma } from '@prisma/client';
import { getPrisma } from '../db/client.js';

type SocketEmitter = (userId: string, event: string, payload: unknown) => void;
let emitToUser: SocketEmitter | null = null;

export function registerNotificationEmitter(emitter: SocketEmitter) {
  emitToUser = emitter;
}

export interface CreateNotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  link?: string;
  metadata?: Record<string, unknown>;
}

export async function createNotification(input: CreateNotificationInput) {
  const prisma = getPrisma();
  const notification = await prisma.notification.create({
    data: {
      userId: input.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      link: input.link ?? null,
      metadataJson: (input.metadata ?? {}) as Prisma.InputJsonValue,
    },
  });

  if (emitToUser) {
    emitToUser(input.userId, 'notification:new', notification);
  }

  return notification;
}
