import { Redis } from 'ioredis';
import { env } from '../config/env.js';
import { logger } from './logger.js';

let redisClient: Redis | null = null;
let redisHealthy = false;

export function buildRedisOptions() {
  const isTls = env.redisUrl.startsWith('rediss://');
  return {
    maxRetriesPerRequest: null as null,
    enableReadyCheck: false,
    lazyConnect: true,
    retryStrategy(times: number) {
      if (times > 5) return null;
      return Math.min(times * 250, 2000);
    },
    ...(isTls ? { tls: {} } : {}),
  };
}

export function getRedisClient(): Redis {
  if (!redisClient) {
    redisClient = new Redis(env.redisUrl, buildRedisOptions());
    redisClient.on('ready', () => {
      redisHealthy = true;
      logger.info({ tls: env.redisUrl.startsWith('rediss://') }, 'Redis client ready');
    });
    redisClient.on('error', (err: Error) => {
      redisHealthy = false;
      logger.warn({ err: err.message }, 'Redis client error');
    });
    redisClient.on('close', () => {
      redisHealthy = false;
    });
  }
  return redisClient;
}

export async function pingRedis(): Promise<{ ok: boolean; latencyMs: number; tls: boolean }> {
  const started = Date.now();
  try {
    const client = getRedisClient();
    if (client.status === 'wait') {
      await client.connect();
    }
    const pong = await client.ping();
    redisHealthy = pong === 'PONG';
    return {
      ok: redisHealthy,
      latencyMs: Date.now() - started,
      tls: env.redisUrl.startsWith('rediss://'),
    };
  } catch {
    redisHealthy = false;
    return {
      ok: false,
      latencyMs: Date.now() - started,
      tls: env.redisUrl.startsWith('rediss://'),
    };
  }
}

export async function closeRedis(): Promise<void> {
  if (redisClient) {
    try {
      await redisClient.quit();
    } catch {
      redisClient.disconnect();
    }
    redisClient = null;
    redisHealthy = false;
  }
}

export function isRedisHealthy(): boolean {
  return redisHealthy;
}
