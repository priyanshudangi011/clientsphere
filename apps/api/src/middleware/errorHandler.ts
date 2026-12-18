import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { ErrorCode } from '@clientsphere/shared';
import { AppError } from '../lib/errors.js';
import { toJsonSafe } from '../lib/serialize.js';
import { logger } from '../lib/logger.js';
import { env } from '../config/env.js';

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  const correlationId = res.locals.correlationId as string | undefined;

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        details: toJsonSafe(err.details),
        correlationId,
      },
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      success: false,
      error: {
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Input validation failed',
        details: err.flatten(),
        correlationId,
      },
    });
  }

  // Handle Prisma unique / FK errors safely without leaking schema details
  const prismaCode = (err as { code?: string })?.code;
  if (prismaCode === 'P2002') {
    return res.status(409).json({
      success: false,
      error: {
        code: ErrorCode.DUPLICATE_RECORD,
        message: 'A conflicting record already exists',
        correlationId,
      },
    });
  }
  if (prismaCode === 'P2025') {
    return res.status(404).json({
      success: false,
      error: {
        code: ErrorCode.NOT_FOUND,
        message: 'Requested record not found',
        correlationId,
      },
    });
  }

  logger.error({ err, correlationId, path: req.originalUrl }, 'Unhandled API error');

  return res.status(500).json({
    success: false,
    error: {
      code: ErrorCode.INTERNAL_ERROR,
      message: env.isProd ? 'Internal server error' : (err as Error)?.message || 'Internal error',
      correlationId,
    },
  });
}
