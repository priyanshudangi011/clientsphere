import { Request, Response, NextFunction } from 'express';
import { ErrorCode } from '@clientsphere/shared';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Protects cookie-authenticated state-changing requests against CSRF by verifying
 * Origin/Referer matches CORS_ORIGIN or a custom X-ClientSphere-CSRF header is present,
 * unless the request uses explicit Bearer authorization.
 */
export function csrfProtection(req: Request, _res: Response, next: NextFunction) {
  if (SAFE_METHODS.has(req.method)) return next();

  // Bearer token API clients and signed webhooks are not vulnerable to ambient cookie CSRF
  if (req.header('authorization')?.startsWith('Bearer ')) return next();
  if (req.path.startsWith('/integrations/webhooks/')) return next();

  const hasCookie = Boolean(req.cookies?.cs_access_token || req.cookies?.cs_refresh_token);
  if (!hasCookie) return next();

  const origin = req.header('origin');
  if (origin && env.corsOrigins.includes(origin)) return next();

  const csrfHeader = req.header('x-clientsphere-csrf');
  if (csrfHeader === '1') return next();

  return next(
    new AppError(403, ErrorCode.FORBIDDEN, 'CSRF verification failed for cookie-authenticated request')
  );
}
