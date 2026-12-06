import { getPrisma } from '../db/client.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  generateOpaqueToken,
  hashPassword,
  hashToken,
  signAccessToken,
  verifyPassword,
} from '../utils/crypto.js';
import { recordAuditLog } from './auditService.js';
import type { UserRole } from '@nexora/shared';

export interface SessionMeta {
  userAgent?: string;
  ipAddress?: string;
  deviceName?: string;
}

function parseDeviceName(ua?: string): string {
  if (!ua) return 'Unknown Device';
  if (ua.includes('Edg/')) return 'Microsoft Edge';
  if (ua.includes('Chrome/')) return 'Google Chrome';
  if (ua.includes('Firefox/')) return 'Mozilla Firefox';
  if (ua.includes('Safari/') && !ua.includes('Chrome/')) return 'Apple Safari';
  return ua.slice(0, 48);
}

async function issueSessionTokens(
  user: { id: string; email: string; role: string },
  meta: SessionMeta
) {
  const prisma = getPrisma();
  const rawRefresh = generateOpaqueToken(48);
  const refreshHash = hashToken(rawRefresh);
  const expiresAt = new Date(Date.now() + env.jwtRefreshExpiresDays * 86400 * 1000);

  const session = await prisma.session.create({
    data: {
      userId: user.id,
      refreshTokenHash: refreshHash,
      userAgent: meta.userAgent ?? null,
      ipAddress: meta.ipAddress ?? null,
      deviceName: meta.deviceName || parseDeviceName(meta.userAgent),
      expiresAt,
    },
  });

  const accessToken = signAccessToken({
    sub: user.id,
    email: user.email,
    role: user.role as UserRole,
    sessionId: session.id,
  });

  return {
    accessToken,
    refreshToken: rawRefresh,
    sessionId: session.id,
    expiresAt,
  };
}

export async function formatSafeUser(userId: string) {
  const prisma = getPrisma();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      role: true,
      status: true,
      emailVerified: true,
      createdAt: true,
      profile: true,
      preferences: true,
    },
  });
  return user;
}

export async function registerUser(
  input: { email: string; password: string; displayName: string; title?: string },
  meta: SessionMeta
) {
  const prisma = getPrisma();
  const normalizedEmail = input.email.trim().toLowerCase();

  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existing) {
    throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
  }

  const passwordHash = await hashPassword(input.password);
  const rawVerifyToken = generateOpaqueToken(32);

  const user = await prisma.user.create({
    data: {
      email: normalizedEmail,
      passwordHash,
      role: 'STANDARD_USER',
      status: 'ACTIVE',
      emailVerified: false,
      profile: {
        create: {
          displayName: input.displayName.trim(),
          title: input.title?.trim() || 'Workspace Member',
          presenceStatus: 'ONLINE',
        },
      },
      preferences: {
        create: {
          theme: 'dark',
        },
      },
      verificationTokens: {
        create: {
          tokenHash: hashToken(rawVerifyToken),
          purpose: 'EMAIL_VERIFY',
          expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
        },
      },
    },
  });

  // Attach new member to default public organization team if present
  const defaultTeam = await prisma.team.findFirst({
    where: { isPrivate: false },
    orderBy: { createdAt: 'asc' },
  });
  if (defaultTeam) {
    await prisma.teamMember.upsert({
      where: { teamId_userId: { teamId: defaultTeam.id, userId: user.id } },
      update: {},
      create: { teamId: defaultTeam.id, userId: user.id, role: 'MEMBER' },
    });
  }

  const tokens = await issueSessionTokens(user, meta);
  const safeUser = await formatSafeUser(user.id);

  await recordAuditLog({
    actorId: user.id,
    action: 'AUTH_REGISTER',
    targetType: 'User',
    targetId: user.id,
    ipAddress: meta.ipAddress,
  });

  if (!env.isProd) {
    logger.info(
      { email: normalizedEmail, verifyToken: rawVerifyToken },
      'Dev Email Verification Token generated'
    );
  }

  return {
    user: safeUser,
    ...tokens,
    ...(!env.isProd ? { devVerificationToken: rawVerifyToken } : {}),
  };
}

export async function loginUser(
  input: { email: string; password: string },
  meta: SessionMeta
) {
  const prisma = getPrisma();
  const normalizedEmail = input.email.trim().toLowerCase();

  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (!user) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    await recordAuditLog({
      actorId: user.id,
      action: 'AUTH_LOGIN_FAILED',
      targetType: 'User',
      targetId: user.id,
      ipAddress: meta.ipAddress,
    });
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  if (user.status === 'SUSPENDED') {
    throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Your account has been suspended by an administrator.');
  }

  await prisma.profile.updateMany({
    where: { userId: user.id },
    data: { presenceStatus: 'ONLINE', lastSeenAt: new Date() },
  });

  const tokens = await issueSessionTokens(user, meta);
  const safeUser = await formatSafeUser(user.id);

  await recordAuditLog({
    actorId: user.id,
    action: 'AUTH_LOGIN',
    targetType: 'User',
    targetId: user.id,
    ipAddress: meta.ipAddress,
  });

  return {
    user: safeUser,
    ...tokens,
  };
}

export async function refreshUserSession(rawRefreshToken: string, meta: SessionMeta) {
  const prisma = getPrisma();
  const tokenHash = hashToken(rawRefreshToken);

  const session = await prisma.session.findUnique({
    where: { refreshTokenHash: tokenHash },
    include: { user: true },
  });

  if (!session) {
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid.');
  }

  // Refresh token reuse detection
  if (session.revokedAt) {
    await prisma.session.updateMany({
      where: { userId: session.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await recordAuditLog({
      actorId: session.userId,
      action: 'AUTH_REFRESH_REUSE_DETECTED',
      targetType: 'Session',
      targetId: session.id,
      ipAddress: meta.ipAddress,
    });
    throw new AppError(401, 'TOKEN_REUSE_DETECTED', 'Session compromised. All sessions revoked.');
  }

  if (session.expiresAt < new Date()) {
    throw new AppError(401, 'REFRESH_EXPIRED', 'Refresh token expired. Please log in again.');
  }

  if (session.user.status === 'SUSPENDED') {
    throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account is suspended.');
  }

  // Rotate: revoke old session and issue a fresh session token
  const newRawRefresh = generateOpaqueToken(48);
  const newExpiresAt = new Date(Date.now() + env.jwtRefreshExpiresDays * 86400 * 1000);

  await prisma.session.update({
    where: { id: session.id },
    data: { revokedAt: new Date() },
  });

  const newSession = await prisma.session.create({
    data: {
      userId: session.userId,
      refreshTokenHash: hashToken(newRawRefresh),
      userAgent: meta.userAgent ?? session.userAgent,
      ipAddress: meta.ipAddress ?? session.ipAddress,
      deviceName: session.deviceName || parseDeviceName(meta.userAgent),
      expiresAt: newExpiresAt,
    },
  });

  const accessToken = signAccessToken({
    sub: session.user.id,
    email: session.user.email,
    role: session.user.role as UserRole,
    sessionId: newSession.id,
  });

  const safeUser = await formatSafeUser(session.user.id);

  return {
    user: safeUser,
    accessToken,
    refreshToken: newRawRefresh,
    sessionId: newSession.id,
    expiresAt: newExpiresAt,
  };
}

export async function logoutSession(sessionId: string, userId: string) {
  const prisma = getPrisma();
  await prisma.session.updateMany({
    where: { id: sessionId, userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });

  const activeCount = await prisma.session.count({
    where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
  });

  if (activeCount === 0) {
    await prisma.profile.updateMany({
      where: { userId },
      data: { presenceStatus: 'OFFLINE', lastSeenAt: new Date() },
    });
  }
}

export async function verifyEmailToken(rawToken: string) {
  const prisma = getPrisma();
  const tokenHash = hashToken(rawToken);
  const record = await prisma.verificationToken.findUnique({ where: { tokenHash } });

  if (!record || record.purpose !== 'EMAIL_VERIFY' || record.usedAt || record.expiresAt < new Date()) {
    throw new AppError(400, 'INVALID_VERIFICATION_TOKEN', 'Verification link is invalid or expired.');
  }

  await prisma.$transaction([
    prisma.verificationToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    }),
    prisma.user.update({
      where: { id: record.userId },
      data: { emailVerified: true },
    }),
  ]);

  return { verified: true };
}

export async function requestPasswordReset(email: string) {
  const prisma = getPrisma();
  const normalizedEmail = email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });

  if (!user) {
    return { sent: true };
  }

  const rawResetToken = generateOpaqueToken(32);
  await prisma.verificationToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(rawResetToken),
      purpose: 'PASSWORD_RESET',
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
  });

  if (!env.isProd) {
    logger.info({ email: normalizedEmail, resetToken: rawResetToken }, 'Dev Password Reset Token');
  }

  return {
    sent: true,
    ...(!env.isProd ? { devResetToken: rawResetToken } : {}),
  };
}

export async function resetPasswordWithToken(rawToken: string, newPassword: string) {
  const prisma = getPrisma();
  const tokenHash = hashToken(rawToken);
  const record = await prisma.verificationToken.findUnique({ where: { tokenHash } });

  if (!record || record.purpose !== 'PASSWORD_RESET' || record.usedAt || record.expiresAt < new Date()) {
    throw new AppError(400, 'INVALID_RESET_TOKEN', 'Password reset token is invalid or expired.');
  }

  const passwordHash = await hashPassword(newPassword);

  await prisma.$transaction([
    prisma.verificationToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    }),
    prisma.user.update({
      where: { id: record.userId },
      data: { passwordHash },
    }),
    prisma.session.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);

  await recordAuditLog({
    actorId: record.userId,
    action: 'AUTH_PASSWORD_RESET',
    targetType: 'User',
    targetId: record.userId,
  });

  return { reset: true };
}
