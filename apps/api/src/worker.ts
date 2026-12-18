import { prisma } from '@clientsphere/database';
import { logger } from './lib/logger.js';
import { closeRedis, pingRedis } from './lib/redis.js';
import { startAutomationRuntime, stopAutomationRuntime } from './services/automationService.js';

async function main() {
  const redisStatus = await pingRedis();
  logger.info({ redisStatus }, 'Starting standalone ClientSphere Automation Worker');
  startAutomationRuntime();
}

main().catch((err) => {
  logger.error({ err }, 'Worker failed to start');
  process.exit(1);
});

async function shutdown(signal: string) {
  logger.info({ signal }, 'Worker graceful shutdown');
  await stopAutomationRuntime();
  await closeRedis();
  await prisma.$disconnect();
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
