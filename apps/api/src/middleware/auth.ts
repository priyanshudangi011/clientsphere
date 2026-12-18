import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '@clientsphere/database';
import { ErrorCode, Permission, UserRole, hasPermission } from '@clientsphere/shared';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';

export interface AuthContext {
  userId: string;
  organizationId: string;
  role: UserRole;
  sessionId: string;
  teamIds: string[];
  email: string;
  firstName: string;
  lastName: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

interface JwtPayload {
  sub: string;
  orgId: string;
  role: UserRole;
  sid: string;
  type: 'access';
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    let token: string | undefined;
    const authHeader = req.header('authorization');
    if (authHeader?.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else if (req.cookies?.cs_access_token) {
      token = req.cookies.cs_access_token;
    }

    if (!token) {
      throw new AppError(401, ErrorCode.UNAUTHORIZED, 'Authentication required');
    }

    let decoded: JwtPayload;
    try {
      decoded = jwt.verify(token, env.jwtAccessSecret) as JwtPayload;
    } catch {
      throw new AppError(401, ErrorCode.UNAUTHORIZED, 'Invalid or expired access token');
    }

    if (decoded.type !== 'access' || !decoded.sub || !decoded.orgId || !decoded.sid) {
      throw new AppError(401, ErrorCode.UNAUTHORIZED, 'Malformed token claims');
    }

    const session = await prisma.session.findUnique({
      where: { id: decoded.sid },
      include: {
        user: {
          include: {
            teamMemberships: {
              select: { teamId: true },
            },
          },
        },
      },
    });

    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt <= new Date() ||
      !session.user.isActive ||
      session.user.id !== decoded.sub ||
      session.user.organizationId !== decoded.orgId
    ) {
      throw new AppError(401, ErrorCode.UNAUTHORIZED, 'Session revoked or expired');
    }

    // Never trust client-supplied role/tenant headers; always derive from verified DB session/user
    req.auth = {
      userId: session.user.id,
      organizationId: session.user.organizationId,
      role: session.user.role as UserRole,
      sessionId: session.id,
      teamIds: session.user.teamMemberships.map((tm) => tm.teamId),
      email: session.user.email,
      firstName: session.user.firstName,
      lastName: session.user.lastName,
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) {
      return next(new AppError(401, ErrorCode.UNAUTHORIZED, 'Authentication required'));
    }
    if (!hasPermission(req.auth.role, permission)) {
      return next(
        new AppError(
          403,
          ErrorCode.FORBIDDEN,
          `Role ${req.auth.role} lacks required permission: ${permission}`
        )
      );
    }
    next();
  };
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) {
      return next(new AppError(401, ErrorCode.UNAUTHORIZED, 'Authentication required'));
    }
    if (!roles.includes(req.auth.role)) {
      return next(new AppError(403, ErrorCode.FORBIDDEN, 'Insufficient role privileges'));
    }
    next();
  };
}
