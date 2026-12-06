import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { LoginInputSchema, RegisterInputSchema } from '@nexora/shared';
import { env } from '../config/env.js';
import { getPrisma } from '../db/client.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  formatSafeUser,
  loginUser,
  logoutSession,
  refreshUserSession,
  registerUser,
  requestPasswordReset,
  resetPasswordWithToken,
  verifyEmailToken,
} from '../services/authService.js';

const REFRESH_COOKIE = 'nexora_refresh';

function setRefreshCookie(res: Response, token: string, expiresAt: Date) {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.cookieSecure,
    expires: expiresAt,
    path: '/api/v1/auth',
  });
}

function getSessionMeta(req: Request) {
  return {
    userAgent: req.headers['user-agent'],
    ipAddress: req.ip,
  };
}

export async function registerHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const data = RegisterInputSchema.parse(req.body);
    const result = await registerUser(data, getSessionMeta(req));
    setRefreshCookie(res, result.refreshToken, result.expiresAt);
    res.status(201).json({
      user: result.user,
      accessToken: result.accessToken,
      sessionId: result.sessionId,
      ...(result.devVerificationToken
        ? { devVerificationToken: result.devVerificationToken }
        : {}),
    });
  } catch (err) {
    next(err);
  }
}

export async function loginHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const data = LoginInputSchema.parse(req.body);
    const result = await loginUser(data, getSessionMeta(req));
    setRefreshCookie(res, result.refreshToken, result.expiresAt);
    res.json({
      user: result.user,
      accessToken: result.accessToken,
      sessionId: result.sessionId,
    });
  } catch (err) {
    next(err);
  }
}

export async function refreshHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const rawRefresh =
      (typeof req.cookies?.[REFRESH_COOKIE] === 'string' && req.cookies[REFRESH_COOKIE]) ||
      (typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : '');

    if (!rawRefresh) {
      throw new AppError(401, 'MISSING_REFRESH_TOKEN', 'Refresh token is missing.');
    }

    const result = await refreshUserSession(rawRefresh, getSessionMeta(req));
    setRefreshCookie(res, result.refreshToken, result.expiresAt);
    res.json({
      user: result.user,
      accessToken: result.accessToken,
      sessionId: result.sessionId,
    });
  } catch (err) {
    next(err);
  }
}

export async function logoutHandler(req: Request, res: Response, next: NextFunction) {
  try {
    if (req.auth) {
      await logoutSession(req.auth.sessionId, req.auth.sub);
    }
    res.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
}

export async function meHandler(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.auth) throw new AppError(401, 'UNAUTHORIZED', 'Not authenticated.');
    const user = await formatSafeUser(req.auth.sub);
    if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
    res.json({ user, sessionId: req.auth.sessionId });
  } catch (err) {
    next(err);
  }
}

export async function verifyEmailHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { token } = z.object({ token: z.string().min(10) }).parse(req.body);
    const result = await verifyEmailToken(token);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function forgotPasswordHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { email } = z.object({ email: z.string().email() }).parse(req.body);
    const result = await requestPasswordReset(email);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function resetPasswordHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { token, password } = z
      .object({
        token: z.string().min(10),
        password: z
          .string()
          .min(8)
          .regex(/[A-Z]/)
          .regex(/[0-9]/),
      })
      .parse(req.body);
    const result = await resetPasswordWithToken(token, password);
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function listSessionsHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const prisma = getPrisma();
    const sessions = await prisma.session.findMany({
      where: { userId: req.auth!.sub, revokedAt: null, expiresAt: { gt: new Date() } },
      select: {
        id: true,
        deviceName: true,
        ipAddress: true,
        createdAt: true,
        lastActiveAt: true,
        expiresAt: true,
      },
      orderBy: { lastActiveAt: 'desc' },
    });
    res.json({ sessions, currentSessionId: req.auth!.sessionId });
  } catch (err) {
    next(err);
  }
}

export async function revokeSessionHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const prisma = getPrisma();
    const id = String(req.params.id);
    const session = await prisma.session.findFirst({
      where: { id, userId: req.auth!.sub },
    });
    if (!session) throw new AppError(404, 'SESSION_NOT_FOUND', 'Session not found.');
    await prisma.session.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
    res.json({ revoked: true });
  } catch (err) {
    next(err);
  }
}
