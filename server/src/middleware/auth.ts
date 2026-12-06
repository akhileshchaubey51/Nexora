import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '@nexora/shared';
import { verifyAccessToken, type AccessTokenPayload } from '../utils/crypto.js';
import { AppError } from './errorHandler.js';
import { getPrisma } from '../db/client.js';

declare global {
  namespace Express {
    interface Request {
      auth?: AccessTokenPayload;
    }
  }
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (typeof req.cookies?.nexora_access === 'string' && req.cookies.nexora_access) {
    return req.cookies.nexora_access;
  }
  return null;
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication token is required.');
    }

    let payload: AccessTokenPayload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw new AppError(401, 'INVALID_TOKEN', 'Access token is invalid or expired.');
    }

    const prisma = getPrisma();
    const session = await prisma.session.findUnique({
      where: { id: payload.sessionId },
      include: { user: { select: { id: true, status: true, role: true } } },
    });

    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      throw new AppError(401, 'SESSION_REVOKED', 'Session is expired or has been revoked.');
    }

    if (session.user.status === 'SUSPENDED') {
      throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended.');
    }

    req.auth = {
      ...payload,
      role: session.user.role as UserRole,
    };
    next();
  } catch (err) {
    next(err);
  }
}

const ROLE_WEIGHT: Record<UserRole, number> = {
  STANDARD_USER: 1,
  MEETING_HOST: 2,
  TEAM_ADMIN: 3,
  PLATFORM_ADMIN: 4,
};

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required.'));
      return;
    }
    if (!allowedRoles.includes(req.auth.role)) {
      next(
        new AppError(
          403,
          'FORBIDDEN',
          'You do not have permission to perform this action.'
        )
      );
      return;
    }
    next();
  };
}

export function requireMinRole(minRole: UserRole) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required.'));
      return;
    }
    if (ROLE_WEIGHT[req.auth.role] < ROLE_WEIGHT[minRole]) {
      next(
        new AppError(
          403,
          'FORBIDDEN',
          `Requires at least ${minRole} privileges.`
        )
      );
      return;
    }
    next();
  };
}
