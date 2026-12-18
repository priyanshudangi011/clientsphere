import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { ErrorCode } from '@clientsphere/shared';
import { env } from './config/env.js';
import { correlationMiddleware } from './middleware/correlation.js';
import { apiRateLimiter } from './middleware/rateLimit.js';
import { csrfProtection } from './middleware/csrf.js';
import { errorHandler } from './middleware/errorHandler.js';
import { buildApiRouter } from './routes/index.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
    })
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || env.corsOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true,
    })
  );

  app.use(
    express.json({
      limit: '4mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );

  app.use(cookieParser());
  app.use(correlationMiddleware);
  app.use('/api/v1', apiRateLimiter, csrfProtection, buildApiRouter());

  app.get('/', (_req, res) => {
    res.json({
      name: 'ClientSphere Enterprise CRM API',
      version: '1.0.0',
      docs: '/api/v1/docs',
      health: '/api/v1/health',
    });
  });

  app.use((_req, res) => {
    res.status(404).json({
      success: false,
      error: {
        code: ErrorCode.NOT_FOUND,
        message: 'Endpoint not found',
        correlationId: res.locals.correlationId,
      },
    });
  });

  app.use(errorHandler);
  return app;
}
