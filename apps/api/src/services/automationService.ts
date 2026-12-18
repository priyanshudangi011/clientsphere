import crypto from 'node:crypto';
import { Queue, Worker, Job } from 'bullmq';
import {
  prisma,
  Prisma,
  AutomationTrigger,
  ExecutionStatus,
  OutboxStatus,
  ConsentChannel,
  ConsentStatus,
} from '@clientsphere/database';
import { ErrorCode } from '@clientsphere/shared';
import { AppError } from '../lib/errors.js';
import { AuthContext } from '../middleware/auth.js';
import { buildRedisOptions, getRedisClient } from '../lib/redis.js';
import { logger } from '../lib/logger.js';
import { metrics } from '../lib/metrics.js';
import { writeAuditLog } from './auditService.js';

export const AUTOMATION_QUEUE_NAME = 'clientsphere-automation';

interface ConditionRule {
  field: string;
  operator: 'eq' | 'neq' | 'gte' | 'lte' | 'contains' | 'in';
  value: string | number | boolean | string[];
}

interface ActionSpec {
  type:
    | 'CREATE_FOLLOWUP_TASK'
    | 'ASSIGN_LEAD'
    | 'SEND_NOTIFICATION'
    | 'SCHEDULE_DELAYED_ACTION'
    | 'DRAFT_SANDBOX_EMAIL'
    | 'ESCALATE_OPPORTUNITY';
  config: Record<string, unknown>;
  delayMinutes?: number;
}

export function evaluateConditions(
  conditions: ConditionRule[],
  payload: Record<string, unknown>
): boolean {
  for (const cond of conditions) {
    const actual = payload[cond.field];
    switch (cond.operator) {
      case 'eq':
        if (actual !== cond.value) return false;
        break;
      case 'neq':
        if (actual === cond.value) return false;
        break;
      case 'gte':
        if (Number(actual ?? 0) < Number(cond.value)) return false;
        break;
      case 'lte':
        if (Number(actual ?? 0) > Number(cond.value)) return false;
        break;
      case 'contains':
        if (!String(actual ?? '').toLowerCase().includes(String(cond.value).toLowerCase())) return false;
        break;
      case 'in':
        if (!Array.isArray(cond.value) || !cond.value.includes(String(actual ?? ''))) return false;
        break;
    }
  }
  return true;
}

let automationQueue: Queue | null = null;
let automationWorker: Worker | null = null;
let outboxTimer: NodeJS.Timeout | null = null;

export function getAutomationQueue(): Queue {
  if (!automationQueue) {
    automationQueue = new Queue(AUTOMATION_QUEUE_NAME, {
      connection: buildRedisOptions() as never,
      prefix: 'clientsphere:bull',
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: 200,
        removeOnFail: 500,
      },
    });
  }
  return automationQueue;
}

export async function listAutomationRules(auth: AuthContext) {
  const [rules, executions] = await Promise.all([
    prisma.automationRule.findMany({
      where: { organizationId: auth.organizationId },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.automationExecution.findMany({
      where: { organizationId: auth.organizationId },
      include: {
        rule: { select: { name: true, triggerEvent: true } },
        steps: { orderBy: { stepIndex: 'asc' } },
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
    }),
  ]);
  return { rules, executions };
}

export async function createAutomationRule(
  auth: AuthContext,
  input: {
    name: string;
    description?: string | null;
    triggerEvent: AutomationTrigger;
    conditions: ConditionRule[];
    actions: ActionSpec[];
    isActive: boolean;
  }
) {
  const rule = await prisma.automationRule.create({
    data: {
      organizationId: auth.organizationId,
      name: input.name,
      description: input.description ?? null,
      triggerEvent: input.triggerEvent,
      conditions: input.conditions as unknown as Prisma.InputJsonValue,
      actions: input.actions as unknown as Prisma.InputJsonValue,
      isActive: input.isActive,
      maxDepth: 3,
      cooldownSeconds: 60,
    },
  });

  await writeAuditLog(prisma, {
    organizationId: auth.organizationId,
    actorId: auth.userId,
    actorRole: auth.role,
    action: 'AUTOMATION_RULE_CREATED',
    entityType: 'AutomationRule',
    entityId: rule.id,
    afterState: { name: rule.name, triggerEvent: rule.triggerEvent },
  });

  return rule;
}

export async function executeAutomationStepPayload(params: {
  organizationId: string;
  executionId: string;
  stepId: string;
  action: ActionSpec;
  eventPayload: Record<string, unknown>;
  aggregateId: string;
  aggregateType: string;
}) {
  const { organizationId, executionId, stepId, action, eventPayload, aggregateId, aggregateType } = params;

  const execution = await prisma.automationExecution.findUnique({
    where: { id: executionId },
    include: { rule: true },
  });
  if (!execution || !execution.rule.isActive) {
    await prisma.automationStep.update({
      where: { id: stepId },
      data: { status: ExecutionStatus.CANCELLED, errorMessage: 'Rule disabled or missing' },
    });
    return { status: 'CANCELLED' };
  }

  let output: Record<string, unknown> = {};
  const targetOwnerId = (eventPayload.ownerId as string) || undefined;

  if (action.type === 'CREATE_FOLLOWUP_TASK') {
    let assigneeId = targetOwnerId;
    if (!assigneeId) {
      const fallbackUser = await prisma.user.findFirst({
        where: { organizationId, isActive: true },
        select: { id: true },
      });
      assigneeId = fallbackUser?.id;
    }
    if (!assigneeId) throw new Error('No active assignee available for follow-up task');

    const dueHours = Number(action.config.dueHours || 24);
    const task = await prisma.task.create({
      data: {
        organizationId,
        assigneeId,
        title: String(action.config.title || 'Automated CRM Follow-up'),
        description: `Created by automation rule "${execution.rule.name}"`,
        priority: (action.config.priority as 'HIGH' | 'MEDIUM' | 'LOW' | 'URGENT') || 'HIGH',
        dueAt: new Date(Date.now() + dueHours * 3600 * 1000),
        leadId: aggregateType === 'Lead' ? aggregateId : null,
        opportunityId: aggregateType === 'Opportunity' ? aggregateId : null,
      },
    });
    output = { taskId: task.id };
  } else if (action.type === 'SEND_NOTIFICATION' || action.type === 'ESCALATE_OPPORTUNITY') {
    const recipient = targetOwnerId
      ? await prisma.user.findFirst({ where: { id: recipientOrNull(targetOwnerId), organizationId, isActive: true } })
      : await prisma.user.findFirst({ where: { organizationId, role: 'SALES_MANAGER', isActive: true } });

    if (recipient) {
      const notif = await prisma.notification.create({
        data: {
          organizationId,
          userId: recipient.id,
          title: String(action.config.title || `Escalation: ${execution.rule.name}`),
          body: String(action.config.reason || `Triggered on ${aggregateType} ${aggregateId}`),
          category: action.type === 'ESCALATE_OPPORTUNITY' ? 'ESCALATION' : 'AUTOMATION',
          linkUrl: aggregateType === 'Opportunity' ? `/opportunities/${aggregateId}` : '/leads',
        },
      });
      output = { notificationId: notif.id };
    }
  } else if (action.type === 'DRAFT_SANDBOX_EMAIL' || action.type === 'SCHEDULE_DELAYED_ACTION') {
    // Re-check Consent before executing delayed/outbound sandbox communications!
    if (aggregateType === 'Opportunity') {
      const opp = await prisma.opportunity.findFirst({
        where: { id: aggregateId, organizationId },
        select: { primaryContactId: true, ownerId: true },
      });
      if (opp?.primaryContactId) {
        const consent = await prisma.consentRecord.findUnique({
          where: {
            organizationId_contactId_channel: {
              organizationId,
              contactId: opp.primaryContactId,
              channel: ConsentChannel.EMAIL,
            },
          },
        });
        if (consent && consent.status === ConsentStatus.REVOKED) {
          await prisma.automationStep.update({
            where: { id: stepId },
            data: {
              status: ExecutionStatus.CANCELLED,
              errorMessage: 'Blocked by revoked EMAIL consent on contact',
              executedAt: new Date(),
            },
          });
          return { status: 'CONSENT_BLOCKED' };
        }
      }
    }

    const act = await prisma.activity.create({
      data: {
        organizationId,
        userId: targetOwnerId ?? null,
        opportunityId: aggregateType === 'Opportunity' ? aggregateId : null,
        leadId: aggregateType === 'Lead' ? aggregateId : null,
        type: 'EMAIL',
        direction: 'OUTBOUND',
        subject: '[SANDBOX DRAFT] Automated Follow-up Check-in',
        body: `Sandbox email draft generated by automation "${execution.rule.name}". No real external email was transmitted.`,
        metadata: { sandbox: true, template: action.config.template || 'default' },
      },
    });
    output = { sandboxActivityId: act.id, sandbox: true };
  }

  await prisma.automationStep.update({
    where: { id: stepId },
    data: {
      status: ExecutionStatus.COMPLETED,
      attemptCount: { increment: 1 },
      outputPayload: output as Prisma.InputJsonValue,
      executedAt: new Date(),
    },
  });

  // Check if all steps for execution completed
  const pendingSteps = await prisma.automationStep.count({
    where: { executionId, status: { in: [ExecutionStatus.PENDING, ExecutionStatus.RUNNING] } },
  });
  if (pendingSteps === 0) {
    await prisma.automationExecution.update({
      where: { id: executionId },
      data: { status: ExecutionStatus.COMPLETED, completedAt: new Date() },
    });
  }

  metrics.recordAutomation(true);
  return { status: 'COMPLETED', output };
}

function recipientOrNull(id: string | undefined): string {
  return id || '';
}

/**
 * Processes an OutboxEvent into matching AutomationRules, enforcing execution depth & dedupKey
 * to prevent infinite automation loops.
 */
export async function dispatchOutboxEvent(outboxId: string) {
  const evt = await prisma.outboxEvent.findUnique({ where: { id: outboxId } });
  if (!evt || evt.status === OutboxStatus.PUBLISHED) return;

  const trigger = evt.eventType as AutomationTrigger;
  const rules = await prisma.automationRule.findMany({
    where: {
      organizationId: evt.organizationId,
      triggerEvent: trigger,
      isActive: true,
    },
  });

  const payload = (evt.payload as Record<string, unknown>) || {};

  for (const rule of rules) {
    // Infinite loop protection
    if (evt.executionDepth >= rule.maxDepth) {
      logger.warn({ ruleId: rule.id, outboxId, depth: evt.executionDepth }, 'Automation depth limit reached; loop prevented');
      continue;
    }

    const conditions = (rule.conditions as unknown as ConditionRule[]) || [];
    if (!evaluateConditions(conditions, payload)) continue;

    const dedupKey = crypto
      .createHash('sha256')
      .update(`${rule.id}:${evt.aggregateId}:${evt.eventType}:${evt.id}`)
      .digest('hex');

    try {
      const execution = await prisma.automationExecution.create({
        data: {
          organizationId: evt.organizationId,
          ruleId: rule.id,
          triggerEventId: evt.id,
          lineageId: evt.lineageId,
          dedupKey,
          executionDepth: evt.executionDepth + 1,
          status: ExecutionStatus.RUNNING,
          entityType: evt.aggregateType,
          entityId: evt.aggregateId,
          startedAt: new Date(),
        },
      });

      const actions = (rule.actions as unknown as ActionSpec[]) || [];
      for (let idx = 0; idx < actions.length; idx++) {
        const action = actions[idx];
        const delayMs = (action.delayMinutes ?? 0) * 60 * 1000;
        const step = await prisma.automationStep.create({
          data: {
            executionId: execution.id,
            stepIndex: idx,
            actionType: action.type,
            status: ExecutionStatus.PENDING,
            scheduledFor: delayMs > 0 ? new Date(Date.now() + delayMs) : new Date(),
            inputPayload: action as unknown as Prisma.InputJsonValue,
          },
        });

        let enqueuedToBull = false;
        try {
          const redis = getRedisClient();
          if (redis.status === 'ready') {
            await getAutomationQueue().add(
              'execute-step',
              {
                organizationId: evt.organizationId,
                executionId: execution.id,
                stepId: step.id,
                action,
                eventPayload: payload,
                aggregateId: evt.aggregateId,
                aggregateType: evt.aggregateType,
              },
              {
                delay: delayMs,
                jobId: `step-${step.id}`,
              }
            );
            enqueuedToBull = true;
          }
        } catch {
          enqueuedToBull = false;
        }

        // Immediate inline execution fallback when delay === 0 and Redis/BullMQ is offline
        if (!enqueuedToBull && delayMs === 0) {
          await executeAutomationStepPayload({
            organizationId: evt.organizationId,
            executionId: execution.id,
            stepId: step.id,
            action,
            eventPayload: payload,
            aggregateId: evt.aggregateId,
            aggregateType: evt.aggregateType,
          });
        }
      }
    } catch (err) {
      // Unique dedupKey conflict safely ignores duplicate delivery
      const code = (err as { code?: string })?.code;
      if (code !== 'P2002') {
        logger.error({ err, ruleId: rule.id, outboxId }, 'Failed dispatching automation rule');
      }
    }
  }

  await prisma.outboxEvent.update({
    where: { id: evt.id },
    data: { status: OutboxStatus.PUBLISHED, publishedAt: new Date(), lockedBy: null, lockedAt: null },
  });
}

/**
 * Distributed-lock-protected Outbox Poller.
 * Acquires a Redis NX lock (when available) so multiple API replicas never double-dispatch outbox rows.
 */
export async function pollOutboxOnce(workerId = `worker-${process.pid}`) {
  let lockAcquired = true;
  const lockKey = 'clientsphere:lock:outbox-poller';
  try {
    const redis = getRedisClient();
    if (redis.status === 'ready') {
      const res = await redis.set(lockKey, workerId, 'PX', 8000, 'NX');
      lockAcquired = res === 'OK';
    }
  } catch {
    lockAcquired = true;
  }

  if (!lockAcquired) return 0;

  const pending = await prisma.outboxEvent.findMany({
    where: {
      status: OutboxStatus.PENDING,
      nextAttemptAt: { lte: new Date() },
    },
    orderBy: { createdAt: 'asc' },
    take: 20,
  });

  let processed = 0;
  for (const evt of pending) {
    try {
      await dispatchOutboxEvent(evt.id);
      processed += 1;
    } catch (err) {
      const attempts = evt.attempts + 1;
      await prisma.outboxEvent.update({
        where: { id: evt.id },
        data: {
          attempts,
          status: attempts >= 5 ? OutboxStatus.FAILED : OutboxStatus.PENDING,
          nextAttemptAt: new Date(Date.now() + Math.pow(2, attempts) * 1000),
          lastError: (err as Error).message,
        },
      });
    }
  }
  return processed;
}

export function startAutomationRuntime() {
  try {
    const redis = getRedisClient();
    if (redis.status === 'wait') {
      redis.connect().catch(() => {});
    }

    if (!automationWorker) {
      automationWorker = new Worker(
        AUTOMATION_QUEUE_NAME,
        async (job: Job) => {
          return executeAutomationStepPayload(job.data);
        },
        {
          connection: buildRedisOptions() as never,
          prefix: 'clientsphere:bull',
          concurrency: 5,
        }
      );

      automationWorker.on('failed', async (job, err) => {
        metrics.recordAutomation(false);
        if (job && job.attemptsMade >= (job.opts.attempts ?? 3)) {
          await prisma.automationStep.updateMany({
            where: { id: job.data?.stepId },
            data: { status: ExecutionStatus.DEAD_LETTER, errorMessage: err.message },
          });
          await prisma.automationExecution.updateMany({
            where: { id: job.data?.executionId },
            data: { status: ExecutionStatus.DEAD_LETTER, errorMessage: err.message },
          });
        }
      });
    }
  } catch (err) {
    logger.warn({ err }, 'BullMQ worker initialization deferred (Redis unavailable)');
  }

  if (!outboxTimer) {
    outboxTimer = setInterval(() => {
      pollOutboxOnce().catch((err) => logger.warn({ err }, 'Outbox poll iteration failed'));
    }, 5000);
  }
}

export async function stopAutomationRuntime() {
  if (outboxTimer) {
    clearInterval(outboxTimer);
    outboxTimer = null;
  }
  if (automationWorker) {
    await automationWorker.close().catch(() => {});
    automationWorker = null;
  }
  if (automationQueue) {
    await automationQueue.close().catch(() => {});
    automationQueue = null;
  }
}

export async function getQueueTelemetry() {
  try {
    const q = getAutomationQueue();
    const counts = await q.getJobCounts('waiting', 'active', 'delayed', 'failed', 'completed');
    return { available: true, counts };
  } catch {
    return { available: false, counts: { waiting: 0, active: 0, delayed: 0, failed: 0, completed: 0 } };
  }
}

export async function triggerManualAutomationTest(auth: AuthContext, ruleId: string) {
  const rule = await prisma.automationRule.findFirst({
    where: { id: ruleId, organizationId: auth.organizationId },
  });
  if (!rule) throw new AppError(404, ErrorCode.NOT_FOUND, 'Automation rule not found');

  const outbox = await prisma.outboxEvent.create({
    data: {
      organizationId: auth.organizationId,
      aggregateType: 'Lead',
      aggregateId: crypto.randomUUID(),
      eventType: rule.triggerEvent,
      payload: { ownerId: auth.userId, score: 90, amountMinor: 15000000, manualTest: true },
      lineageId: crypto.randomUUID(),
      executionDepth: 0,
    },
  });

  await dispatchOutboxEvent(outbox.id);
  return { outboxId: outbox.id, dispatched: true };
}
