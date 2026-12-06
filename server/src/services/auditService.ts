import type { Prisma } from '@prisma/client';
import { getPrisma } from '../db/client.js';
import { logger } from '../config/logger.js';

export interface AuditInput {
  actorId?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}

export async function recordAuditLog(input: AuditInput): Promise<void> {
  try {
    const prisma = getPrisma();
    await prisma.auditLog.create({
      data: {
        actorId: input.actorId ?? null,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId ?? null,
        ipAddress: input.ipAddress ?? null,
        metadataJson: (input.metadata ?? {}) as Prisma.InputJsonValue,
      },
    });
  } catch (err) {
    logger.warn({ err, action: input.action }, 'Failed to persist audit log');
  }
}
