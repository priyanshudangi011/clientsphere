export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 4000),
  appUrl: process.env.APP_URL || 'http://localhost:3000',
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:3000,http://127.0.0.1:3000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  databaseUrl: process.env.DATABASE_URL || '',
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
  redisKeyPrefix: process.env.REDIS_KEY_PREFIX || 'clientsphere:',
  jwtAccessSecret:
    process.env.JWT_ACCESS_SECRET || 'dev-clientsphere-access-secret-change-in-production-min-32',
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET || 'dev-clientsphere-refresh-secret-change-in-production-min-32',
  jwtAccessTtl: process.env.JWT_ACCESS_TTL || '15m',
  jwtRefreshTtlDays: Number(process.env.JWT_REFRESH_TTL_DAYS || 7),
  cookieSecure: process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production',
  enableDemoRoleSwitch:
    process.env.NODE_ENV !== 'production' && process.env.ENABLE_DEMO_ROLE_SWITCH === 'true',
  enableEmbeddedWorker: process.env.ENABLE_EMBEDDED_WORKER !== 'false',
  salesIntelligenceUrl: process.env.SALES_INTELLIGENCE_URL || 'http://localhost:8000',
  serviceSharedSecret:
    process.env.SERVICE_SHARED_SECRET || 'dev-clientsphere-service-shared-secret',
  webhookSigningSecret:
    process.env.WEBHOOK_SIGNING_SECRET || 'dev-clientsphere-webhook-hmac-secret',
  aiProvider: process.env.AI_PROVIDER || 'deterministic-mock',
  aiApiKey: process.env.AI_API_KEY || '',
  aiBaseUrl: process.env.AI_BASE_URL || 'https://api.openai.com/v1',
  aiModel: process.env.AI_MODEL || 'gpt-4o-mini',
  aiTimeoutMs: Number(process.env.AI_TIMEOUT_MS || 12000),
};
