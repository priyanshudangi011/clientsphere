import { prisma, ApprovalStatus, Prisma, TaskPriority } from '@clientsphere/database';
import { ErrorCode, UserRole } from '@clientsphere/shared';
import { AppError } from '../lib/errors.js';
import { metrics } from '../lib/metrics.js';
import { AuthContext } from '../middleware/auth.js';
import { writeAuditLog } from '../services/auditService.js';

export type McpToolName =
  | 'search_authorized_contacts'
  | 'get_opportunity_summary'
  | 'list_pending_followups'
  | 'get_pipeline_forecast'
  | 'propose_followup_task'
  | 'create_approved_followup_task';

export interface McpToolDefinition {
  name: McpToolName;
  description: string;
  readOnly: boolean;
  requiresApproval: boolean;
  allowedRoles: UserRole[];
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'search_authorized_contacts',
    description: 'Search contacts authorized for the caller tenant and role (field-restricted).',
    readOnly: true,
    requiresApproval: false,
    allowedRoles: [
      UserRole.SALES_REP,
      UserRole.SALES_MANAGER,
      UserRole.MARKETING_USER,
      UserRole.SUPPORT_USER,
      UserRole.CRM_ADMIN,
    ],
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 20 } },
      required: ['query'],
    },
  },
  {
    name: 'get_opportunity_summary',
    description: 'Retrieve authorized opportunity details, stage, risk score, and recent activities.',
    readOnly: true,
    requiresApproval: false,
    allowedRoles: [UserRole.SALES_REP, UserRole.SALES_MANAGER, UserRole.CRM_ADMIN],
    inputSchema: {
      type: 'object',
      properties: { opportunityId: { type: 'string', format: 'uuid' } },
      required: ['opportunityId'],
    },
  },
  {
    name: 'list_pending_followups',
    description: 'List open or overdue follow-up tasks assigned to the user or opportunity.',
    readOnly: true,
    requiresApproval: false,
    allowedRoles: [
      UserRole.SALES_REP,
      UserRole.SALES_MANAGER,
      UserRole.SUPPORT_USER,
      UserRole.CRM_ADMIN,
    ],
    inputSchema: {
      type: 'object',
      properties: { opportunityId: { type: 'string', format: 'uuid' } },
    },
  },
  {
    name: 'get_pipeline_forecast',
    description: 'Calculate currency-separated open pipeline and weighted revenue forecast.',
    readOnly: true,
    requiresApproval: false,
    allowedRoles: [UserRole.SALES_REP, UserRole.SALES_MANAGER, UserRole.CRM_ADMIN],
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'propose_followup_task',
    description: 'Draft a structured follow-up task proposal without mutating CRM state.',
    readOnly: true,
    requiresApproval: false,
    allowedRoles: [UserRole.SALES_REP, UserRole.SALES_MANAGER, UserRole.CRM_ADMIN],
    inputSchema: {
      type: 'object',
      properties: {
        opportunityId: { type: 'string', format: 'uuid' },
        title: { type: 'string' },
        priority: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] },
        dueDays: { type: 'integer', minimum: 1, maximum: 30 },
      },
      required: ['opportunityId', 'title'],
    },
  },
  {
    name: 'create_approved_followup_task',
    description: 'Execute an approved follow-up task creation idempotently with audit logging.',
    readOnly: false,
    requiresApproval: true,
    allowedRoles: [UserRole.SALES_REP, UserRole.SALES_MANAGER, UserRole.CRM_ADMIN],
    inputSchema: {
      type: 'object',
      properties: {
        approvalId: { type: 'string', format: 'uuid' },
        opportunityId: { type: 'string', format: 'uuid' },
        title: { type: 'string' },
        priority: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] },
        dueAt: { type: 'string', format: 'date-time' },
      },
      required: ['approvalId', 'opportunityId', 'title'],
    },
  },
];

export async function executeControlledMcpTool(
  auth: AuthContext,
  toolName: McpToolName,
  args: Record<string, unknown>,
  agentRunId?: string
) {
  const started = Date.now();
  const def = MCP_TOOLS.find((t) => t.name === toolName);
  if (!def) {
    throw new AppError(400, ErrorCode.VALIDATION_ERROR, `Unknown or disallowed MCP tool: ${toolName}`);
  }
  if (!def.allowedRoles.includes(auth.role)) {
    throw new AppError(403, ErrorCode.FORBIDDEN, `Role ${auth.role} cannot execute tool ${toolName}`);
  }

  let result: Record<string, unknown>;
  try {
    switch (toolName) {
      case 'search_authorized_contacts': {
        const q = String(args.query || '').trim();
        const limit = Math.min(20, Math.max(1, Number(args.limit || 5)));
        const contacts = await prisma.contact.findMany({
          where: {
            organizationId: auth.organizationId,
            isMerged: false,
            OR: [
              { firstName: { contains: q, mode: 'insensitive' } },
              { lastName: { contains: q, mode: 'insensitive' } },
              { email: { contains: q, mode: 'insensitive' } },
            ],
          },
          select: { id: true, firstName: true, lastName: true, email: true, jobTitle: true },
          take: limit,
        });
        result = { count: contacts.length, contacts };
        break;
      }

      case 'get_opportunity_summary': {
        const oppId = String(args.opportunityId || '');
        const opp = await prisma.opportunity.findFirst({
          where: {
            id: oppId,
            organizationId: auth.organizationId,
            ...(auth.role === UserRole.SALES_REP
              ? { OR: [{ ownerId: auth.userId }, { collaborators: { some: { userId: auth.userId } } }] }
              : {}),
          },
          include: {
            stage: true,
            company: { select: { id: true, name: true } },
            activities: { orderBy: { occurredAt: 'desc' }, take: 5, select: { type: true, subject: true, occurredAt: true } },
          },
        });
        if (!opp) throw new AppError(404, ErrorCode.NOT_FOUND, 'Authorized opportunity not found');
        result = {
          opportunityId: opp.id,
          title: opp.title,
          company: opp.company.name,
          stage: opp.stage.name,
          amountMinor: Number(opp.amountMinor),
          currency: opp.currency,
          probability: opp.probability,
          riskScore: opp.riskScore,
          nextAction: opp.nextAction,
          recentActivities: opp.activities,
        };
        break;
      }

      case 'list_pending_followups': {
        const oppId = args.opportunityId ? String(args.opportunityId) : undefined;
        const tasks = await prisma.task.findMany({
          where: {
            organizationId: auth.organizationId,
            status: { in: ['OPEN', 'IN_PROGRESS'] },
            ...(oppId ? { opportunityId: oppId } : { assigneeId: auth.userId }),
          },
          select: { id: true, title: true, status: true, priority: true, dueAt: true },
          orderBy: { dueAt: 'asc' },
          take: 15,
        });
        result = { count: tasks.length, tasks };
        break;
      }

      case 'get_pipeline_forecast': {
        const opps = await prisma.opportunity.findMany({
          where: {
            organizationId: auth.organizationId,
            stage: { isClosedLost: false },
            ...(auth.role === UserRole.SALES_REP
              ? { OR: [{ ownerId: auth.userId }, { collaborators: { some: { userId: auth.userId } } }] }
              : {}),
          },
          include: { stage: true },
        });
        const byCurrency: Record<string, { openMinor: number; weightedMinor: number; wonMinor: number }> = {};
        for (const o of opps) {
          if (!byCurrency[o.currency]) {
            byCurrency[o.currency] = { openMinor: 0, weightedMinor: 0, wonMinor: 0 };
          }
          const amt = Number(o.amountMinor);
          if (o.stage.isClosedWon) byCurrency[o.currency].wonMinor += amt;
          else {
            byCurrency[o.currency].openMinor += amt;
            byCurrency[o.currency].weightedMinor += Math.round((amt * o.probability) / 100);
          }
        }
        result = { byCurrency, opportunityCount: opps.length };
        break;
      }

      case 'propose_followup_task': {
        const oppId = String(args.opportunityId || '');
        const dueDays = Math.min(30, Math.max(1, Number(args.dueDays || 2)));
        const dueAt = new Date(Date.now() + dueDays * 24 * 3600 * 1000).toISOString();
        result = {
          proposalOnly: true,
          opportunityId: oppId,
          title: String(args.title || 'Follow up with stakeholder'),
          priority: String(args.priority || 'HIGH'),
          dueAt,
        };
        break;
      }

      case 'create_approved_followup_task': {
        const approvalId = String(args.approvalId || '');
        const approval = await prisma.agentApproval.findFirst({
          where: { id: approvalId, organizationId: auth.organizationId },
        });
        if (!approval || approval.status !== ApprovalStatus.APPROVED) {
          throw new AppError(403, ErrorCode.APPROVAL_REQUIRED, 'Human approval is required before executing write tool');
        }

        // Idempotent check: return existing task if already created for this approval/run
        const existingTask = await prisma.task.findFirst({
          where: { organizationId: auth.organizationId, sourceAgentRunId: approval.agentRunId },
        });
        if (existingTask) {
          result = { idempotentReplay: true, taskId: existingTask.id, title: existingTask.title };
          break;
        }

        const oppId = String(args.opportunityId || '');
        const opp = await prisma.opportunity.findFirst({
          where: { id: oppId, organizationId: auth.organizationId },
        });
        if (!opp) throw new AppError(404, ErrorCode.NOT_FOUND, 'Opportunity not found');

        const created = await prisma.$transaction(async (tx) => {
          const task = await tx.task.create({
            data: {
              organizationId: auth.organizationId,
              assigneeId: opp.ownerId,
              createdById: auth.userId,
              opportunityId: opp.id,
              contactId: opp.primaryContactId,
              title: String(args.title),
              description: `Created via approved MCP tool (Approval ${approval.id})`,
              priority: (String(args.priority || 'HIGH') as TaskPriority),
              dueAt: args.dueAt ? new Date(String(args.dueAt)) : new Date(Date.now() + 48 * 3600 * 1000),
              sourceAgentRunId: approval.agentRunId,
            },
          });

          await writeAuditLog(tx, {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            actorRole: auth.role,
            action: 'MCP_WRITE_EXECUTED',
            entityType: 'Task',
            entityId: task.id,
            afterState: { approvalId: approval.id, toolName },
          });

          return task;
        });

        result = { created: true, taskId: created.id, title: created.title };
        break;
      }
    }

    await prisma.toolExecution.create({
      data: {
        organizationId: auth.organizationId,
        agentRunId: agentRunId ?? null,
        userId: auth.userId,
        toolName,
        isWriteTool: !def.readOnly,
        inputArgs: args as Prisma.InputJsonValue,
        outputResult: result as Prisma.InputJsonValue,
        status: 'SUCCESS',
        latencyMs: Date.now() - started,
      },
    });
    metrics.recordTool(true);
    return result;
  } catch (err) {
    await prisma.toolExecution.create({
      data: {
        organizationId: auth.organizationId,
        agentRunId: agentRunId ?? null,
        userId: auth.userId,
        toolName,
        isWriteTool: !def.readOnly,
        inputArgs: args as Prisma.InputJsonValue,
        status: 'FAILED',
        latencyMs: Date.now() - started,
        errorMessage: (err as Error).message,
      },
    });
    metrics.recordTool(false);
    throw err;
  }
}

export async function handleMcpJsonRpc(
  auth: AuthContext,
  body: { jsonrpc?: string; id?: string | number; method?: string; params?: Record<string, unknown> }
) {
  const id = body.id ?? 1;
  if (body.method === 'tools/list') {
    const allowed = MCP_TOOLS.filter((t) => t.allowedRoles.includes(auth.role));
    return { jsonrpc: '2.0', id, result: { tools: allowed } };
  }
  if (body.method === 'tools/call') {
    const name = String(body.params?.name || '') as McpToolName;
    const args = (body.params?.arguments as Record<string, unknown>) || {};
    const toolResult = await executeControlledMcpTool(auth, name, args);
    return {
      jsonrpc: '2.0',
      id,
      result: { content: [{ type: 'text', text: JSON.stringify(toolResult) }], structuredContent: toolResult },
    };
  }
  throw new AppError(400, ErrorCode.VALIDATION_ERROR, `Unsupported MCP method: ${body.method}`);
}
