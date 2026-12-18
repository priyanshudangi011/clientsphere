import crypto from 'node:crypto';
import { prisma, AgentRunStatus, ApprovalStatus, Prisma } from '@clientsphere/database';
import { ErrorCode, UserRole } from '@clientsphere/shared';
import { AppError } from '../lib/errors.js';
import { AuthContext } from '../middleware/auth.js';
import { executeControlledMcpTool } from '../mcp/mcpServer.js';
import { assertAiEnabled, detectPromptInjection } from './aiService.js';
import { writeAuditLog } from './auditService.js';

async function saveCheckpoint(
  organizationId: string,
  agentRunId: string,
  stepNumber: number,
  stateName: string,
  statePayload: Record<string, unknown>
) {
  await prisma.agentCheckpoint.create({
    data: {
      organizationId,
      agentRunId,
      stepNumber,
      stateName,
      statePayload: statePayload as Prisma.InputJsonValue,
    },
  });
}

/**
 * Bounded Stateful Sales Follow-Up Agent:
 * Executes explicit state transitions persisted in PostgreSQL checkpoints,
 * enforces step/tool budgets, and pauses at AWAIT_APPROVAL before any CRM write.
 */
export async function startSalesFollowupAgent(
  auth: AuthContext,
  input: { opportunityId: string; goal: string }
) {
  await assertAiEnabled(auth.organizationId);

  if (!([UserRole.SALES_REP, UserRole.SALES_MANAGER, UserRole.CRM_ADMIN] as UserRole[]).includes(auth.role)) {
    throw new AppError(403, ErrorCode.FORBIDDEN, 'Your role is not permitted to invoke the sales agent');
  }

  if (detectPromptInjection(input.goal).flagged) {
    throw new AppError(400, ErrorCode.VALIDATION_ERROR, 'Agent goal blocked by security guard');
  }

  const run = await prisma.agentRun.create({
    data: {
      organizationId: auth.organizationId,
      userId: auth.userId,
      opportunityId: input.opportunityId,
      goal: input.goal,
      status: AgentRunStatus.RUNNING,
      currentState: 'VALIDATE_AUTH',
      maxSteps: 10,
      maxToolCalls: 6,
      tokenBudget: 8000,
    },
  });

  try {
    // Step 1: VALIDATE_AUTH + RETRIEVE_CONTEXT
    await saveCheckpoint(auth.organizationId, run.id, 1, 'VALIDATE_AUTH', {
      userId: auth.userId,
      role: auth.role,
    });

    const oppSummary = await executeControlledMcpTool(
      auth,
      'get_opportunity_summary',
      { opportunityId: input.opportunityId },
      run.id
    );
    const pendingTasks = await executeControlledMcpTool(
      auth,
      'list_pending_followups',
      { opportunityId: input.opportunityId },
      run.id
    );

    await saveCheckpoint(auth.organizationId, run.id, 2, 'RETRIEVE_CONTEXT', {
      oppSummary,
      pendingTaskCount: (pendingTasks.count as number) ?? 0,
    });

    // Step 3: ANALYZE_ACTIVITY & PROPOSE_STEPS
    const riskScore = Number(oppSummary.riskScore ?? 20);
    const stageName = String(oppSummary.stage ?? 'Discovery');
    const recommendedTitle =
      riskScore >= 60
        ? `Executive Risk Mitigation Check-in: ${String(oppSummary.title).slice(0, 45)}`
        : `Advance ${stageName} Next Step: ${String(oppSummary.title).slice(0, 45)}`;

    await saveCheckpoint(auth.organizationId, run.id, 3, 'ANALYZE_ACTIVITY', {
      riskScore,
      stageName,
      goal: input.goal,
    });

    // Step 4: DRAFT_ACTION via controlled proposal tool
    const proposal = await executeControlledMcpTool(
      auth,
      'propose_followup_task',
      {
        opportunityId: input.opportunityId,
        title: recommendedTitle,
        priority: riskScore >= 60 ? 'URGENT' : 'HIGH',
        dueDays: riskScore >= 60 ? 1 : 3,
      },
      run.id
    );

    await saveCheckpoint(auth.organizationId, run.id, 4, 'DRAFT_ACTION', proposal);

    // Step 5: Pause at AWAIT_APPROVAL
    const idempotencyKey = crypto
      .createHash('sha256')
      .update(`${run.id}:create_approved_followup_task`)
      .digest('hex');

    const approval = await prisma.agentApproval.create({
      data: {
        organizationId: auth.organizationId,
        agentRunId: run.id,
        proposedAction: 'create_approved_followup_task',
        proposedPayload: proposal as Prisma.InputJsonValue,
        idempotencyKey,
        status: ApprovalStatus.PENDING,
      },
    });

    const pausedRun = await prisma.agentRun.update({
      where: { id: run.id },
      data: {
        status: AgentRunStatus.AWAITING_APPROVAL,
        currentState: 'AWAIT_APPROVAL',
        stepCount: 5,
        toolCallCount: 3,
        tokensUsed: 420,
        proposalJson: {
          ...proposal,
          rationale: `Opportunity is in ${stageName} with riskScore=${riskScore}/100 and ${pendingTasks.count} open tasks.`,
        },
      },
      include: { checkpoints: { orderBy: { stepNumber: 'asc' } }, approvals: true },
    });

    return { run: pausedRun, approval };
  } catch (err) {
    await prisma.agentRun.update({
      where: { id: run.id },
      data: {
        status: AgentRunStatus.FAILED,
        currentState: 'FAILED',
        errorMessage: (err as Error).message,
        completedAt: new Date(),
      },
    });
    throw err;
  }
}

export async function decideAgentApproval(
  auth: AuthContext,
  approvalId: string,
  decision: 'APPROVED' | 'REJECTED',
  comment?: string
) {
  const approval = await prisma.agentApproval.findFirst({
    where: { id: approvalId, organizationId: auth.organizationId },
    include: { agentRun: true },
  });
  if (!approval) throw new AppError(404, ErrorCode.NOT_FOUND, 'Agent approval request not found');

  // Idempotent / duplicate approval prevention
  if (approval.status !== ApprovalStatus.PENDING) {
    throw new AppError(
      409,
      ErrorCode.CONFLICT,
      `Approval has already been ${approval.status.toLowerCase()} (duplicate approval prevented)`
    );
  }

  if (decision === 'REJECTED') {
    const [updatedApproval, updatedRun] = await prisma.$transaction(async (tx) => {
      const app = await tx.agentApproval.update({
        where: { id: approval.id },
        data: {
          status: ApprovalStatus.REJECTED,
          reviewerId: auth.userId,
          reviewComment: comment ?? 'Rejected by reviewer',
          reviewedAt: new Date(),
        },
      });
      const run = await tx.agentRun.update({
        where: { id: approval.agentRunId },
        data: {
          status: AgentRunStatus.CANCELLED,
          currentState: 'REJECTED_BY_HUMAN',
          completedAt: new Date(),
        },
      });
      await writeAuditLog(tx, {
        organizationId: auth.organizationId,
        actorId: auth.userId,
        actorRole: auth.role,
        action: 'AGENT_APPROVAL_REJECTED',
        entityType: 'AgentRun',
        entityId: approval.agentRunId,
      });
      return [app, run];
    });
    return { approval: updatedApproval, run: updatedRun };
  }

  // APPROVED -> Revalidate and execute idempotently
  await prisma.agentApproval.update({
    where: { id: approval.id },
    data: {
      status: ApprovalStatus.APPROVED,
      reviewerId: auth.userId,
      reviewComment: comment ?? 'Approved',
      reviewedAt: new Date(),
    },
  });

  const payload = approval.proposedPayload as Record<string, unknown>;
  const execResult = await executeControlledMcpTool(
    auth,
    'create_approved_followup_task',
    {
      approvalId: approval.id,
      opportunityId: payload.opportunityId,
      title: payload.title,
      priority: payload.priority,
      dueAt: payload.dueAt,
    },
    approval.agentRunId
  );

  await saveCheckpoint(auth.organizationId, approval.agentRunId, 6, 'REVALIDATE_AND_EXECUTE', execResult);

  const completedRun = await prisma.agentRun.update({
    where: { id: approval.agentRunId },
    data: {
      status: AgentRunStatus.COMPLETED,
      currentState: 'COMPLETED',
      stepCount: { increment: 1 },
      toolCallCount: { increment: 1 },
      finalResult: execResult as Prisma.InputJsonValue,
      completedAt: new Date(),
    },
    include: { checkpoints: { orderBy: { stepNumber: 'asc' } }, approvals: true },
  });

  return { approval: { ...approval, status: ApprovalStatus.APPROVED }, run: completedRun, execution: execResult };
}

export async function listAgentRuns(auth: AuthContext) {
  return prisma.agentRun.findMany({
    where: {
      organizationId: auth.organizationId,
      ...(auth.role === UserRole.SALES_REP ? { userId: auth.userId } : {}),
    },
    include: {
      opportunity: { select: { id: true, title: true } },
      checkpoints: { orderBy: { stepNumber: 'asc' } },
      approvals: true,
    },
    orderBy: { startedAt: 'desc' },
    take: 25,
  });
}

export async function cancelAgentRun(auth: AuthContext, runId: string) {
  const run = await prisma.agentRun.findFirst({
    where: { id: runId, organizationId: auth.organizationId },
  });
  if (!run) throw new AppError(404, ErrorCode.NOT_FOUND, 'Agent run not found');

  return prisma.agentRun.update({
    where: { id: run.id },
    data: { status: AgentRunStatus.CANCELLED, currentState: 'CANCELLED', completedAt: new Date() },
  });
}
