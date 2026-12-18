import { prisma, UserRole, Prisma } from '@clientsphere/database';
import { ErrorCode } from '@clientsphere/shared';
import { AppError } from '../lib/errors.js';
import { AuthContext } from '../middleware/auth.js';
import { metrics } from '../lib/metrics.js';
import { pingRedis } from '../lib/redis.js';
import { getQueueTelemetry } from './automationService.js';
import { writeAuditLog } from './auditService.js';

export async function listOrgUsersAndTeams(auth: AuthContext) {
  const [users, teams] = await Promise.all([
    prisma.user.findMany({
      where: { organizationId: auth.organizationId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        isActive: true,
        quotaMinor: true,
        currency: true,
        lastLoginAt: true,
        teamMemberships: { include: { team: { select: { id: true, name: true, code: true } } } },
      },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.team.findMany({
      where: { organizationId: auth.organizationId },
      include: { _count: { select: { memberships: true, opportunities: true } } },
    }),
  ]);
  return { users, teams };
}

export async function updateUserRole(auth: AuthContext, targetUserId: string, role: UserRole) {
  const user = await prisma.user.findFirst({
    where: { id: targetUserId, organizationId: auth.organizationId },
  });
  if (!user) throw new AppError(404, ErrorCode.NOT_FOUND, 'User not found in organization');

  return prisma.$transaction(async (tx) => {
    const updated = await tx.user.update({
      where: { id: user.id },
      data: { role },
      select: { id: true, email: true, role: true, firstName: true, lastName: true },
    });
    await writeAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'USER_ROLE_UPDATED',
      entityType: 'User',
      entityId: user.id,
      beforeState: { role: user.role },
      afterState: { role },
    });
    return updated;
  });
}

export async function listCustomFields(auth: AuthContext) {
  return prisma.customFieldDefinition.findMany({
    where: { organizationId: auth.organizationId },
    orderBy: [{ entityType: 'asc' }, { fieldKey: 'asc' }],
  });
}

export async function createCustomField(
  auth: AuthContext,
  input: {
    entityType: 'LEAD' | 'CONTACT' | 'COMPANY' | 'OPPORTUNITY';
    fieldKey: string;
    label: string;
    fieldType: 'TEXT' | 'NUMBER' | 'BOOLEAN' | 'DATE' | 'SELECT';
    options?: string[];
    isRequired?: boolean;
  }
) {
  return prisma.customFieldDefinition.create({
    data: {
      organizationId: auth.organizationId,
      entityType: input.entityType,
      fieldKey: input.fieldKey,
      label: input.label,
      fieldType: input.fieldType,
      options: (input.options as Prisma.InputJsonValue) ?? Prisma.JsonNull,
      isRequired: input.isRequired ?? false,
    },
  });
}

export async function listAuditLogs(auth: AuthContext, limit = 50) {
  return prisma.auditLog.findMany({
    where: { organizationId: auth.organizationId },
    include: { actor: { select: { id: true, email: true, firstName: true, lastName: true } } },
    orderBy: { createdAt: 'desc' },
    take: Math.min(200, limit),
  });
}

export async function getObservabilitySnapshot(auth: AuthContext) {
  const [dbCheck, redisCheck, queueTelemetry, aiStats, aiLogs, featureFlag, prompts] =
    await Promise.all([
      prisma.$queryRaw`SELECT 1 AS ok`.then(() => true).catch(() => false),
      pingRedis(),
      getQueueTelemetry(),
      prisma.aiRequestLog.aggregate({
        where: { organizationId: auth.organizationId },
        _count: { _all: true },
        _avg: { latencyMs: true },
      }),
      prisma.aiRequestLog.findMany({
        where: { organizationId: auth.organizationId },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      prisma.featureFlag.findUnique({
        where: { organizationId_key: { organizationId: auth.organizationId, key: 'ai_enabled' } },
      }),
      prisma.promptVersion.findMany({
        where: { organizationId: auth.organizationId },
        orderBy: [{ promptKey: 'asc' }, { version: 'desc' }],
      }),
    ]);

  return {
    httpMetrics: metrics.snapshot(),
    dependencies: {
      postgres: { ok: dbCheck },
      redis: redisCheck,
      queue: queueTelemetry,
    },
    ai: {
      enabled: featureFlag?.enabled ?? true,
      totalRequests: aiStats._count._all,
      avgLatencyMs: Math.round(aiStats._avg.latencyMs ?? 0),
      recentLogs: aiLogs,
      prompts,
    },
  };
}

export async function toggleAiKillSwitch(auth: AuthContext, enabled: boolean, reason?: string) {
  const flag = await prisma.featureFlag.upsert({
    where: { organizationId_key: { organizationId: auth.organizationId, key: 'ai_enabled' } },
    update: { enabled, configJson: { killSwitchReason: reason ?? null, updatedBy: auth.userId } },
    create: {
      organizationId: auth.organizationId,
      key: 'ai_enabled',
      enabled,
      configJson: { killSwitchReason: reason ?? null, updatedBy: auth.userId },
    },
  });

  await writeAuditLog(prisma, {
    organizationId: auth.organizationId,
    actorId: auth.userId,
    actorRole: auth.role,
    action: enabled ? 'AI_KILL_SWITCH_RESUMED' : 'AI_KILL_SWITCH_ACTIVATED',
    entityType: 'FeatureFlag',
    entityId: flag.id,
    afterState: { enabled, reason },
  });

  return flag;
}

export async function rollbackPromptVersion(auth: AuthContext, promptKey: string, targetVersion: number) {
  const target = await prisma.promptVersion.findUnique({
    where: {
      organizationId_promptKey_version: {
        organizationId: auth.organizationId,
        promptKey,
        version: targetVersion,
      },
    },
  });
  if (!target) throw new AppError(404, ErrorCode.NOT_FOUND, 'Prompt version not found');

  await prisma.$transaction(async (tx) => {
    await tx.promptVersion.updateMany({
      where: { organizationId: auth.organizationId, promptKey },
      data: { isActive: false },
    });
    await tx.promptVersion.update({
      where: { id: target.id },
      data: { isActive: true },
    });
    await writeAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'PROMPT_VERSION_ROLLBACK',
      entityType: 'PromptVersion',
      entityId: target.id,
      afterState: { promptKey, activeVersion: targetVersion },
    });
  });

  return target;
}
