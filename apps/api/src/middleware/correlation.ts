import crypto from 'node:crypto';
import { Request, Response, NextFunction } from 'express';
import { metrics } from '../lib/metrics.js';
import { logger } from '../lib/logger.js';

export function correlationMiddleware(req: Request, res: Response, next: NextFunction) {
  const incoming = req.header('x-request-id');
  const correlationId = incoming && incoming.length <= 128 ? incoming : crypto.randomUUID();
  res.locals.correlationId = correlationId;
  res.setHeader('X-Request-Id', correlationId);

  const started = Date.now();
  res.on('finish', () => {
    const durationMs = Date.now() - started;
    metrics.recordHttp(durationMs, res.statusCode);
    logger.info({
      correlationId,
      method: req.method,
      path: req.originalUrl,
      statusCode: res.statusCode,
      durationMs,
    });
  });

  next();
}
