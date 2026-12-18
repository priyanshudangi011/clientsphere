import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '@clientsphere/database';
import { ErrorCode, UserRole } from '@clientsphere/shared';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { writeAuditLog } from './auditService.js';

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function signAccessToken(payload: {
  sub: string;
  orgId: string;
  role: UserRole;
  sid: string;
}): string {
  return jwt.sign({ ...payload, type: 'access' }, env.jwtAccessSecret, {
    expiresIn: env.jwtAccessTtl as jwt.SignOptions['expiresIn'],
  });
}

function generateRefreshTokenValue(): string {
  return crypto.randomBytes(48).toString('base64url');
}

export async function loginWithPassword(params: {
  email: string;
  password: string;
  ipAddress?: string;
  userAgent?: string;
  correlationId?: string;
}) {
  const email = params.email.trim().toLowerCase();
  const user = await prisma.user.findUnique({
    where: { email },
    include: {
      organization: true,
      teamMemberships: { include: { team: true } },
    },
  });

  if (!user || !user.isActive || !user.organization.isActive) {
    throw new AppError(401, ErrorCode.UNAUTHORIZED, 'Invalid email or password');
  }

  const valid = await bcrypt.compare(params.password, user.passwordHash);
  if (!valid) {
    await writeAuditLog(prisma, {
      organizationId: user.organizationId,
      actorId: user.id,
      actorRole: user.role,
      action: 'LOGIN_FAILED',
      entityType: 'User',
      entityId: user.id,
      correlationId: params.correlationId,
      ipAddress: params.ipAddress,
    });
    throw new AppError(401, ErrorCode.UNAUTHORIZED, 'Invalid email or password');
  }

  const expiresAt = new Date(Date.now() + env.jwtRefreshTtlDays * 24 * 60 * 60 * 1000);
  const rawRefresh = generateRefreshTokenValue();
  const familyId = crypto.randomUUID();

  const session = await prisma.$transaction(async (tx) => {
    const createdSession = await tx.session.create({
      data: {
        userId: user.id,
        organizationId: user.organizationId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
        expiresAt,
      },
    });

    await tx.refreshToken.create({
      data: {
        sessionId: createdSession.id,
        userId: user.id,
        tokenHash: hashToken(rawRefresh),
        familyId,
        expiresAt,
      },
    });

    await tx.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await writeAuditLog(tx, {
      organizationId: user.organizationId,
      actorId: user.id,
      actorRole: user.role,
      action: 'LOGIN_SUCCESS',
      entityType: 'Session',
      entityId: createdSession.id,
      correlationId: params.correlationId,
      ipAddress: params.ipAddress,
    });

    return createdSession;
  });

  const accessToken = signAccessToken({
    sub: user.id,
    orgId: user.organizationId,
    role: user.role as UserRole,
    sid: session.id,
  });

  return {
    accessToken,
    refreshToken: rawRefresh,
    expiresAt: session.expiresAt,
    user: {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      organization: {
        id: user.organization.id,
        slug: user.organization.slug,
        name: user.organization.name,
        defaultCurrency: user.organization.defaultCurrency,
      },
      teams: user.teamMemberships.map((m) => ({
        id: m.team.id,
        code: m.team.code,
        name: m.team.name,
        isLead: m.isLead,
      })),
    },
  };
}

/**
 * Refresh token rotation with family reuse detection.
 * If a previously rotated (revoked) refresh token is presented again,
 * the entire token family and session are immediately revoked as a security incident.
 */
export async function rotateRefreshToken(params: {
  rawRefreshToken: string;
  ipAddress?: string;
  correlationId?: string;
}) {
  const tokenHash = hashToken(params.rawRefreshToken);
  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: {
      session: true,
      user: {
        include: {
          organization: true,
          teamMemberships: { include: { team: true } },
        },
      },
    },
  });

  if (!existing) {
    throw new AppError(401, ErrorCode.UNAUTHORIZED, 'Invalid refresh token');
  }

  // Reuse detection!
  if (existing.revokedAt !== null || existing.replacedById !== null) {
    await prisma.$transaction(async (tx) => {
      await tx.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.session.update({
        where: { id: existing.sessionId },
        data: { revokedAt: new Date() },
      });
      await writeAuditLog(tx, {
        organizationId: existing.user.organizationId,
        actorId: existing.userId,
        actorRole: existing.user.role,
        action: 'REFRESH_TOKEN_REUSE_DETECTED',
        entityType: 'Session',
        entityId: existing.sessionId,
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        metadata: { familyId: existing.familyId },
      });
    });
    throw new AppError(
      401,
      ErrorCode.UNAUTHORIZED,
      'Refresh token reuse detected; session family revoked'
    );
  }

  if (
    existing.expiresAt <= new Date() ||
    existing.session.revokedAt !== null ||
    !existing.user.isActive
  ) {
    throw new AppError(401, ErrorCode.UNAUTHORIZED, 'Refresh token or session expired');
  }

  const nextRaw = generateRefreshTokenValue();
  const nextExpires = new Date(Date.now() + env.jwtRefreshTtlDays * 24 * 60 * 60 * 1000);

  await prisma.$transaction(async (tx) => {
    const nextToken = await tx.refreshToken.create({
      data: {
        sessionId: existing.sessionId,
        userId: existing.userId,
        tokenHash: hashToken(nextRaw),
        familyId: existing.familyId,
        expiresAt: nextExpires,
      },
    });

    await tx.refreshToken.update({
      where: { id: existing.id },
      data: {
        revokedAt: new Date(),
        replacedById: nextToken.id,
      },
    });
  });

  const accessToken = signAccessToken({
    sub: existing.user.id,
    orgId: existing.user.organizationId,
    role: existing.user.role as UserRole,
    sid: existing.sessionId,
  });

  return {
    accessToken,
    refreshToken: nextRaw,
    expiresAt: nextExpires,
    user: {
      id: existing.user.id,
      email: existing.user.email,
      firstName: existing.user.firstName,
      lastName: existing.user.lastName,
      role: existing.user.role,
      organization: {
        id: existing.user.organization.id,
        slug: existing.user.organization.slug,
        name: existing.user.organization.name,
        defaultCurrency: existing.user.organization.defaultCurrency,
      },
      teams: existing.user.teamMemberships.map((m) => ({
        id: m.team.id,
        code: m.team.code,
        name: m.team.name,
        isLead: m.isLead,
      })),
    },
  };
}

export async function logoutSession(sessionId: string, organizationId: string, userId: string) {
  await prisma.$transaction(async (tx) => {
    await tx.session.updateMany({
      where: { id: sessionId, organizationId, userId },
      data: { revokedAt: new Date() },
    });
    await tx.refreshToken.updateMany({
      where: { sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await writeAuditLog(tx, {
      organizationId,
      actorId: userId,
      action: 'LOGOUT',
      entityType: 'Session',
      entityId: sessionId,
    });
  });
}

export async function getUserProfile(userId: string, organizationId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, organizationId },
    include: {
      organization: true,
      teamMemberships: { include: { team: true } },
    },
  });
  if (!user) throw new AppError(404, ErrorCode.NOT_FOUND, 'User not found');
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    role: user.role,
    quotaMinor: user.quotaMinor,
    currency: user.currency,
    organization: {
      id: user.organization.id,
      slug: user.organization.slug,
      name: user.organization.name,
      defaultCurrency: user.organization.defaultCurrency,
    },
    teams: user.teamMemberships.map((m) => ({
      id: m.team.id,
      code: m.team.code,
      name: m.team.name,
      isLead: m.isLead,
    })),
  };
}
