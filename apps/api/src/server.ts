import { prisma } from '@clientsphere/database';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { closeRedis } from './lib/redis.js';
import { startAutomationRuntime, stopAutomationRuntime } from './services/automationService.js';
import { createApp } from './app.js';

const app = createApp();

const server = app.listen(env.port, () => {
  logger.info({ port: env.port, nodeEnv: env.nodeEnv }, 'ClientSphere Express API listening');
  if (env.enableEmbeddedWorker) {
    startAutomationRuntime();
    logger.info('Embedded BullMQ worker & outbox poller started');
  }
});

async function shutdown(signal: string) {
  logger.info({ signal }, 'Graceful shutdown initiated');
  server.close(async () => {
    await stopAutomationRuntime();
    await closeRedis();
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
