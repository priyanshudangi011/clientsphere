import crypto from 'node:crypto';
import { prisma, Prisma } from '@clientsphere/database';

export interface AuditInput {
  organizationId: string;
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  correlationId?: string;
  ipAddress?: string;
  beforeState?: unknown;
  afterState?: unknown;
  metadata?: unknown;
}

export async function writeAuditLog(
  tx: Prisma.TransactionClient | typeof prisma,
  input: AuditInput
) {
  return tx.auditLog.create({
    data: {
      organizationId: input.organizationId,
      actorId: input.actorId ?? null,
      actorRole: input.actorRole ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      correlationId: input.correlationId ?? null,
      ipAddress: input.ipAddress ?? null,
      beforeState: (input.beforeState as Prisma.InputJsonValue) ?? Prisma.JsonNull,
      afterState: (input.afterState as Prisma.InputJsonValue) ?? Prisma.JsonNull,
      metadata: (input.metadata as Prisma.InputJsonValue) ?? Prisma.JsonNull,
    },
  });
}

export async function writeOutboxEvent(
  tx: Prisma.TransactionClient | typeof prisma,
  params: {
    organizationId: string;
    aggregateType: string;
    aggregateId: string;
    eventType: string;
    payload: Record<string, unknown>;
    lineageId?: string;
    executionDepth?: number;
  }
) {
  return tx.outboxEvent.create({
    data: {
      organizationId: params.organizationId,
      aggregateType: params.aggregateType,
      aggregateId: params.aggregateId,
      eventType: params.eventType,
      payload: params.payload as Prisma.InputJsonValue,
      lineageId: params.lineageId || crypto.randomUUID(),
      executionDepth: params.executionDepth ?? 0,
    },
  });
}
