import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import swaggerUi from 'swagger-ui-express';
import {
  prisma,
  ConsentChannel,
  ConsentStatus,
  TaskStatus,
  CollaboratorRole,
  UserRole as PrismaUserRole,
} from '@clientsphere/database';
import {
  AgentApprovalDecisionSchema,
  AgentRunRequestSchema,
  AiChatRequestSchema,
  AutomationRuleSchema,
  ConvertLeadSchema,
  CreateActivitySchema,
  CreateCompanySchema,
  CreateContactSchema,
  CreateLeadSchema,
  CreateOpportunitySchema,
  CreateTaskSchema,
  ErrorCode,
  LoginSchema,
  MoveOpportunityStageSchema,
  PaginationQuerySchema,
  UpdateOpportunitySchema,
} from '@clientsphere/shared';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { sendSuccess } from '../lib/serialize.js';
import { pingRedis } from '../lib/redis.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { authRateLimiter } from '../middleware/rateLimit.js';
import * as authService from '../services/authService.js';
import * as leadService from '../services/leadService.js';
import * as ccService from '../services/contactCompanyService.js';
import * as oppService from '../services/opportunityService.js';
import * as actTaskService from '../services/activityTaskService.js';
import * as autoService from '../services/automationService.js';
import * as integService from '../services/integrationService.js';
import * as aiService from '../services/aiService.js';
import * as agentService from '../services/agentService.js';
import * as adminService from '../services/adminService.js';
import * as importAnalyticsService from '../services/importAnalyticsProxyService.js';
import { handleMcpJsonRpc, MCP_TOOLS } from '../mcp/mcpServer.js';
import { openApiSpec } from '../docs/openapi.js';

const param = (req: Request, key: string): string => String(req.params[key] ?? '');

const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };

function setAuthCookies(res: Response, accessToken: string, refreshToken: string) {
  const base = {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: 'lax' as const,
    path: '/',
  };
  res.cookie('cs_access_token', accessToken, { ...base, maxAge: 15 * 60 * 1000 });
  res.cookie('cs_refresh_token', refreshToken, {
    ...base,
    maxAge: env.jwtRefreshTtlDays * 24 * 60 * 60 * 1000,
  });
}

function clearAuthCookies(res: Response) {
  res.clearCookie('cs_access_token', { path: '/' });
  res.clearCookie('cs_refresh_token', { path: '/' });
}

export function buildApiRouter(): Router {
  const router = Router();

  // OpenAPI & Swagger UI
  router.get('/openapi.json', (_req, res) => res.json(openApiSpec));
  router.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  // Health & Readiness
  router.get(
    '/health',
    asyncHandler(async (_req, res) => {
      const [dbOk, redis] = await Promise.all([
        prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false),
        pingRedis(),
      ]);
      return sendSuccess(res, {
        status: dbOk ? 'ok' : 'degraded',
        service: 'clientsphere-api',
        postgres: dbOk,
        redis,
        timestamp: new Date().toISOString(),
      });
    })
  );

  // ==================== AUTHENTICATION ====================
  router.post(
    '/auth/login',
    authRateLimiter,
    asyncHandler(async (req, res) => {
      const body = LoginSchema.parse(req.body);
      const result = await authService.loginWithPassword({
        email: body.email,
        password: body.password,
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
        correlationId: res.locals.correlationId,
      });
      setAuthCookies(res, result.accessToken, result.refreshToken);
      return sendSuccess(res, result);
    })
  );

  router.post(
    '/auth/refresh',
    authRateLimiter,
    asyncHandler(async (req, res) => {
      const rawRefresh = req.cookies?.cs_refresh_token || req.body?.refreshToken;
      if (!rawRefresh || typeof rawRefresh !== 'string') {
        throw new AppError(401, ErrorCode.UNAUTHORIZED, 'Refresh token missing');
      }
      const result = await authService.rotateRefreshToken({
        rawRefreshToken: rawRefresh,
        ipAddress: req.ip,
        correlationId: res.locals.correlationId,
      });
      setAuthCookies(res, result.accessToken, result.refreshToken);
      return sendSuccess(res, result);
    })
  );

  router.post(
    '/auth/logout',
    requireAuth,
    asyncHandler(async (req, res) => {
      await authService.logoutSession(req.auth!.sessionId, req.auth!.organizationId, req.auth!.userId);
      clearAuthCookies(res);
      return sendSuccess(res, { loggedOut: true });
    })
  );

  router.get(
    '/auth/me',
    requireAuth,
    asyncHandler(async (req, res) => {
      const profile = await authService.getUserProfile(req.auth!.userId, req.auth!.organizationId);
      return sendSuccess(res, profile);
    })
  );

  // ==================== DASHBOARD & SEARCH ====================
  router.get(
    '/dashboard/overview',
    requireAuth,
    asyncHandler(async (req, res) => {
      const data = await actTaskService.getDashboardOverview(req.auth!);
      return sendSuccess(res, data);
    })
  );

  router.get(
    '/search',
    requireAuth,
    asyncHandler(async (req, res) => {
      const q = String(req.query.q || '');
      const results = await actTaskService.globalSearch(req.auth!, q);
      return sendSuccess(res, results);
    })
  );

  // ==================== LEADS & IMPORT ====================
  router.get(
    '/leads',
    requireAuth,
    requirePermission('leads:read'),
    asyncHandler(async (req, res) => {
      const q = PaginationQuerySchema.parse(req.query);
      const data = await leadService.listLeads(req.auth!, {
        ...q,
        status: req.query.status ? String(req.query.status) : undefined,
        segment: req.query.segment ? String(req.query.segment) : undefined,
      });
      return sendSuccess(res, data.items, 200, {
        page: data.page,
        pageSize: data.pageSize,
        total: data.total,
        totalPages: data.totalPages,
      });
    })
  );

  router.post(
    '/leads',
    requireAuth,
    requirePermission('leads:write'),
    asyncHandler(async (req, res) => {
      const body = CreateLeadSchema.parse(req.body);
      const lead = await leadService.createLead(req.auth!, body, res.locals.correlationId);
      return sendSuccess(res, lead, 201);
    })
  );

  router.post(
    '/leads/:id/assign',
    requireAuth,
    requirePermission('leads:assign'),
    asyncHandler(async (req, res) => {
      const body = z.object({ ownerId: z.string().uuid(), teamId: z.string().uuid().optional() }).parse(req.body);
      const lead = await leadService.assignLead(
        req.auth!,
        param(req, 'id'),
        body.ownerId,
        body.teamId,
        res.locals.correlationId
      );
      return sendSuccess(res, lead);
    })
  );

  router.post(
    '/leads/:id/convert',
    requireAuth,
    requirePermission('leads:convert'),
    asyncHandler(async (req, res) => {
      const body = ConvertLeadSchema.parse(req.body ?? {});
      const result = await leadService.convertLead(
        req.auth!,
        param(req, 'id'),
        body,
        res.locals.correlationId
      );
      return sendSuccess(res, result);
    })
  );

  router.get(
    '/leads/imports',
    requireAuth,
    requirePermission('leads:import'),
    asyncHandler(async (req, res) => {
      const batches = await importAnalyticsService.listImportBatches(req.auth!);
      return sendSuccess(res, batches);
    })
  );

  router.post(
    '/leads/import',
    requireAuth,
    requirePermission('leads:import'),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          fileName: z.string().min(1).max(200),
          csvContent: z.string().min(1).max(2_000_000),
          dryRun: z.boolean().default(false),
          idempotencyKey: z.string().max(128).optional(),
        })
        .parse(req.body);
      const result = await importAnalyticsService.processCsvLeadImport(req.auth!, body);
      return sendSuccess(res, result, result.idempotentReplay ? 200 : 201);
    })
  );

  // ==================== CONTACTS, COMPANIES & DUPLICATES ====================
  router.get(
    '/contacts',
    requireAuth,
    requirePermission('contacts:read'),
    asyncHandler(async (req, res) => {
      const q = PaginationQuerySchema.parse(req.query);
      const data = await ccService.listContacts(req.auth!, q);
      return sendSuccess(res, data.items, 200, {
        page: data.page,
        pageSize: data.pageSize,
        total: data.total,
        totalPages: data.totalPages,
      });
    })
  );

  router.post(
    '/contacts',
    requireAuth,
    requirePermission('contacts:write'),
    asyncHandler(async (req, res) => {
      const body = CreateContactSchema.parse(req.body);
      const contact = await ccService.createContact(req.auth!, body, res.locals.correlationId);
      return sendSuccess(res, contact, 201);
    })
  );

  router.get(
    '/contacts/:id',
    requireAuth,
    requirePermission('contacts:read'),
    asyncHandler(async (req, res) => {
      const contact = await ccService.getContactDetail(req.auth!, param(req, 'id'));
      return sendSuccess(res, contact);
    })
  );

  router.post(
    '/contacts/:id/companies',
    requireAuth,
    requirePermission('contacts:write'),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          companyId: z.string().uuid(),
          roleTitle: z.string().max(120).optional(),
          isPrimary: z.boolean().default(false),
        })
        .parse(req.body);
      const link = await ccService.linkContactToCompany(
        req.auth!,
        param(req, 'id'),
        body.companyId,
        body.roleTitle,
        body.isPrimary
      );
      return sendSuccess(res, link);
    })
  );

  router.get(
    '/companies',
    requireAuth,
    requirePermission('companies:read'),
    asyncHandler(async (req, res) => {
      const q = PaginationQuerySchema.parse(req.query);
      const data = await ccService.listCompanies(req.auth!, q);
      return sendSuccess(res, data.items, 200, {
        page: data.page,
        pageSize: data.pageSize,
        total: data.total,
        totalPages: data.totalPages,
      });
    })
  );

  router.post(
    '/companies',
    requireAuth,
    requirePermission('companies:write'),
    asyncHandler(async (req, res) => {
      const body = CreateCompanySchema.parse(req.body);
      const company = await ccService.createCompany(req.auth!, body, res.locals.correlationId);
      return sendSuccess(res, company, 201);
    })
  );

  router.get(
    '/companies/:id',
    requireAuth,
    requirePermission('companies:read'),
    asyncHandler(async (req, res) => {
      const company = await ccService.getCompanyDetail(req.auth!, param(req, 'id'));
      return sendSuccess(res, company);
    })
  );

  router.get(
    '/duplicates',
    requireAuth,
    requirePermission('duplicates:read'),
    asyncHandler(async (req, res) => {
      const candidates = await ccService.listDuplicateCandidates(req.auth!);
      return sendSuccess(res, candidates);
    })
  );

  router.post(
    '/duplicates/merge',
    requireAuth,
    requirePermission('duplicates:merge'),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          primaryContactId: z.string().uuid(),
          secondaryContactId: z.string().uuid(),
          candidateId: z.string().uuid().optional(),
        })
        .parse(req.body);
      const merged = await ccService.mergeDuplicateContacts(req.auth!, body, res.locals.correlationId);
      return sendSuccess(res, merged);
    })
  );

  // ==================== PIPELINES & OPPORTUNITIES ====================
  router.get(
    '/pipelines',
    requireAuth,
    asyncHandler(async (req, res) => {
      const pipelines = await oppService.listPipelines(req.auth!);
      return sendSuccess(res, pipelines);
    })
  );

  router.get(
    '/opportunities',
    requireAuth,
    requirePermission('opportunities:read'),
    asyncHandler(async (req, res) => {
      const q = PaginationQuerySchema.parse(req.query);
      const data = await oppService.listOpportunities(req.auth!, {
        ...q,
        stageId: req.query.stageId ? String(req.query.stageId) : undefined,
        teamId: req.query.teamId ? String(req.query.teamId) : undefined,
      });
      return sendSuccess(res, data.items, 200, {
        page: data.page,
        pageSize: data.pageSize,
        total: data.total,
        totalPages: data.totalPages,
      });
    })
  );

  router.post(
    '/opportunities',
    requireAuth,
    requirePermission('opportunities:write'),
    asyncHandler(async (req, res) => {
      const body = CreateOpportunitySchema.parse(req.body);
      const opp = await oppService.createOpportunity(req.auth!, body, res.locals.correlationId);
      return sendSuccess(res, opp, 201);
    })
  );

  router.get(
    '/opportunities/:id',
    requireAuth,
    requirePermission('opportunities:read'),
    asyncHandler(async (req, res) => {
      const opp = await oppService.getOpportunityDetail(req.auth!, param(req, 'id'));
      return sendSuccess(res, opp);
    })
  );

  router.patch(
    '/opportunities/:id',
    requireAuth,
    requirePermission('opportunities:write'),
    asyncHandler(async (req, res) => {
      const body = UpdateOpportunitySchema.parse(req.body);
      const opp = await oppService.updateOpportunity(
        req.auth!,
        param(req, 'id'),
        body,
        res.locals.correlationId
      );
      return sendSuccess(res, opp);
    })
  );

  router.post(
    '/opportunities/:id/stage',
    requireAuth,
    requirePermission('opportunities:move_stage'),
    asyncHandler(async (req, res) => {
      const body = MoveOpportunityStageSchema.parse(req.body);
      const opp = await oppService.moveOpportunityStage(
        req.auth!,
        param(req, 'id'),
        body,
        res.locals.correlationId
      );
      return sendSuccess(res, opp);
    })
  );

  router.post(
    '/opportunities/:id/collaborators',
    requireAuth,
    requirePermission('opportunities:collaborate'),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          userId: z.string().uuid(),
          role: z.nativeEnum(CollaboratorRole).default(CollaboratorRole.CO_SELLER),
          canEdit: z.boolean().default(true),
        })
        .parse(req.body);
      const collab = await oppService.addOpportunityCollaborator(
        req.auth!,
        param(req, 'id'),
        body.userId,
        body.role,
        body.canEdit
      );
      return sendSuccess(res, collab, 201);
    })
  );

  // ==================== ACTIVITIES, TASKS, NOTES, NOTIFICATIONS ====================
  router.get(
    '/activities',
    requireAuth,
    requirePermission('activities:read'),
    asyncHandler(async (req, res) => {
      const q = PaginationQuerySchema.parse(req.query);
      const data = await actTaskService.listActivities(req.auth!, {
        ...q,
        contactId: req.query.contactId ? String(req.query.contactId) : undefined,
        opportunityId: req.query.opportunityId ? String(req.query.opportunityId) : undefined,
      });
      return sendSuccess(res, data.items, 200, { page: data.page, pageSize: data.pageSize, total: data.total });
    })
  );

  router.post(
    '/activities',
    requireAuth,
    requirePermission('activities:write'),
    asyncHandler(async (req, res) => {
      const body = CreateActivitySchema.parse(req.body);
      const act = await actTaskService.createActivity(req.auth!, body);
      return sendSuccess(res, act, 201);
    })
  );

  router.get(
    '/tasks',
    requireAuth,
    requirePermission('tasks:read'),
    asyncHandler(async (req, res) => {
      const q = PaginationQuerySchema.parse(req.query);
      const data = await actTaskService.listTasks(req.auth!, {
        ...q,
        status: req.query.status ? String(req.query.status) : undefined,
        mineOnly: req.query.mineOnly === 'true',
      });
      return sendSuccess(res, data.items, 200, { page: data.page, pageSize: data.pageSize, total: data.total });
    })
  );

  router.post(
    '/tasks',
    requireAuth,
    requirePermission('tasks:write'),
    asyncHandler(async (req, res) => {
      const body = CreateTaskSchema.parse(req.body);
      const task = await actTaskService.createTask(req.auth!, body);
      return sendSuccess(res, task, 201);
    })
  );

  router.patch(
    '/tasks/:id/status',
    requireAuth,
    requirePermission('tasks:write'),
    asyncHandler(async (req, res) => {
      const body = z.object({ status: z.nativeEnum(TaskStatus) }).parse(req.body);
      const task = await actTaskService.updateTaskStatus(req.auth!, param(req, 'id'), body.status);
      return sendSuccess(res, task);
    })
  );

  router.post(
    '/notes',
    requireAuth,
    requirePermission('notes:write'),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          content: z.string().min(1).max(5000),
          isInternal: z.boolean().default(false),
          leadId: z.string().uuid().optional().nullable(),
          contactId: z.string().uuid().optional().nullable(),
          companyId: z.string().uuid().optional().nullable(),
          opportunityId: z.string().uuid().optional().nullable(),
        })
        .parse(req.body);
      const note = await actTaskService.createNote(req.auth!, body);
      return sendSuccess(res, note, 201);
    })
  );

  router.get(
    '/notifications',
    requireAuth,
    asyncHandler(async (req, res) => {
      const items = await actTaskService.listNotifications(req.auth!);
      return sendSuccess(res, items);
    })
  );

  router.post(
    '/notifications/:id/read',
    requireAuth,
    asyncHandler(async (req, res) => {
      await actTaskService.markNotificationRead(req.auth!, param(req, 'id'));
      return sendSuccess(res, { read: true });
    })
  );

  // ==================== ANALYTICS & FORECASTING ====================
  router.get(
    '/analytics/intelligence',
    requireAuth,
    requirePermission('analytics:read'),
    asyncHandler(async (req, res) => {
      const data = await importAnalyticsService.getSalesIntelligenceAnalytics(req.auth!);
      return sendSuccess(res, data);
    })
  );

  // ==================== WORKFLOW AUTOMATION ====================
  router.get(
    '/automations',
    requireAuth,
    requirePermission('automations:read'),
    asyncHandler(async (req, res) => {
      const data = await autoService.listAutomationRules(req.auth!);
      return sendSuccess(res, data);
    })
  );

  router.post(
    '/automations',
    requireAuth,
    requirePermission('automations:write'),
    asyncHandler(async (req, res) => {
      const body = AutomationRuleSchema.parse(req.body);
      const rule = await autoService.createAutomationRule(req.auth!, body);
      return sendSuccess(res, rule, 201);
    })
  );

  router.post(
    '/automations/:id/test',
    requireAuth,
    requirePermission('automations:write'),
    asyncHandler(async (req, res) => {
      const result = await autoService.triggerManualAutomationTest(req.auth!, param(req, 'id'));
      return sendSuccess(res, result);
    })
  );

  // ==================== INTEGRATIONS, CONSENT & WEBHOOKS ====================
  router.get(
    '/integrations',
    requireAuth,
    requirePermission('integrations:read'),
    asyncHandler(async (req, res) => {
      const data = await integService.listIntegrations(req.auth!);
      return sendSuccess(res, data);
    })
  );

  router.post(
    '/integrations/:provider/sandbox-test',
    requireAuth,
    requirePermission('integrations:write'),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          recipientEmail: z.string().email().optional(),
          subject: z.string().max(200).optional(),
          contactId: z.string().uuid().optional(),
        })
        .parse(req.body ?? {});
      const result = await integService.runSandboxIntegrationTest(req.auth!, param(req, 'provider'), body);
      return sendSuccess(res, result);
    })
  );

  router.post(
    '/consent',
    requireAuth,
    requirePermission('consent:write'),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          contactId: z.string().uuid(),
          channel: z.nativeEnum(ConsentChannel),
          status: z.nativeEnum(ConsentStatus),
          source: z.string().min(1).max(120),
          proofReference: z.string().max(120).optional(),
        })
        .parse(req.body);
      const rec = await integService.updateConsentRecord(req.auth!, body);
      return sendSuccess(res, rec);
    })
  );

  router.post(
    '/integrations/webhooks/:orgSlug/:provider',
    asyncHandler(async (req, res) => {
      const signature = req.header('x-clientsphere-signature') || '';
      const timestamp = req.header('x-clientsphere-timestamp') || '';
      const externalEventId = String(req.body?.eventId || req.header('x-event-id') || '');
      if (!externalEventId) {
        throw new AppError(400, ErrorCode.VALIDATION_ERROR, 'Missing external eventId for replay protection');
      }
      const rawBody = (req as Request & { rawBody?: string }).rawBody || JSON.stringify(req.body);
      const evt = await integService.ingestSignedWebhook({
        orgSlug: param(req, 'orgSlug'),
        provider: param(req, 'provider'),
        externalEventId,
        timestamp,
        signature,
        rawBody,
        payload: req.body,
      });
      return sendSuccess(res, evt);
    })
  );

  // ==================== AI ASSISTANT, RAG, AGENTS & MCP ====================
  router.get(
    '/ai/conversations',
    requireAuth,
    requirePermission('ai:use'),
    asyncHandler(async (req, res) => {
      const convos = await aiService.listAiConversations(req.auth!);
      return sendSuccess(res, convos);
    })
  );

  router.post(
    '/ai/chat',
    requireAuth,
    requirePermission('ai:use'),
    asyncHandler(async (req, res) => {
      const body = AiChatRequestSchema.parse(req.body);
      const reply = await aiService.runAssistantChat(req.auth!, body);
      return sendSuccess(res, reply);
    })
  );

  router.post(
    '/ai/chat/stream',
    requireAuth,
    requirePermission('ai:use'),
    asyncHandler(async (req, res) => {
      const body = AiChatRequestSchema.parse(req.body);
      const reply = await aiService.runAssistantChat(req.auth!, body);
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

      const tokens = reply.message.content.split(' ');
      for (let i = 0; i < tokens.length; i += 6) {
        const chunk = tokens.slice(i, i + 6).join(' ') + (i + 6 < tokens.length ? ' ' : '');
        res.write(`data: ${JSON.stringify({ type: 'delta', text: chunk })}\n\n`);
      }
      res.write(`data: ${JSON.stringify({ type: 'done', meta: reply })}\n\n`);
      res.end();
    })
  );

  router.post(
    '/ai/feedback',
    requireAuth,
    requirePermission('ai:use'),
    asyncHandler(async (req, res) => {
      const body = z
        .object({ messageId: z.string().uuid(), rating: z.number().int().min(1).max(5), comment: z.string().max(500).optional() })
        .parse(req.body);
      const fb = await aiService.submitAiFeedback(req.auth!, body.messageId, body.rating, body.comment);
      return sendSuccess(res, fb);
    })
  );

  router.post(
    '/ai/knowledge',
    requireAuth,
    requirePermission('admin:ai_ops'),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          title: z.string().min(2).max(200),
          sourceType: z.string().min(2).max(60).default('PLAYBOOK'),
          content: z.string().min(10).max(50000),
          accessScope: z.enum(['ORG_ALL', 'TEAM_RESTRICTED']).default('ORG_ALL'),
          teamId: z.string().uuid().optional().nullable(),
          allowedRoles: z.array(z.string()).optional(),
        })
        .parse(req.body);
      const doc = await aiService.ingestKnowledgeDocument(req.auth!, body);
      return sendSuccess(res, doc, 201);
    })
  );

  router.post(
    '/ai/knowledge/:id/revoke',
    requireAuth,
    requirePermission('admin:ai_ops'),
    asyncHandler(async (req, res) => {
      const doc = await aiService.revokeKnowledgeDocument(req.auth!, param(req, 'id'));
      return sendSuccess(res, doc);
    })
  );

  router.get(
    '/ai/knowledge/search',
    requireAuth,
    requirePermission('ai:use'),
    asyncHandler(async (req, res) => {
      const q = String(req.query.q || '');
      const chunks = await aiService.retrieveAuthorizedKnowledge(req.auth!, q, 5);
      return sendSuccess(res, chunks);
    })
  );

  // Stateful Agentic Workflows
  router.get(
    '/agents/runs',
    requireAuth,
    requirePermission('ai:agent_run'),
    asyncHandler(async (req, res) => {
      const runs = await agentService.listAgentRuns(req.auth!);
      return sendSuccess(res, runs);
    })
  );

  router.post(
    '/agents/runs',
    requireAuth,
    requirePermission('ai:agent_run'),
    asyncHandler(async (req, res) => {
      const body = AgentRunRequestSchema.parse(req.body);
      const result = await agentService.startSalesFollowupAgent(req.auth!, body);
      return sendSuccess(res, result, 201);
    })
  );

  router.post(
    '/agents/approvals/:approvalId/decision',
    requireAuth,
    requirePermission('ai:agent_approve'),
    asyncHandler(async (req, res) => {
      const body = AgentApprovalDecisionSchema.parse(req.body);
      const result = await agentService.decideAgentApproval(
        req.auth!,
        param(req, 'approvalId'),
        body.decision,
        body.comment
      );
      return sendSuccess(res, result);
    })
  );

  router.post(
    '/agents/runs/:runId/cancel',
    requireAuth,
    requirePermission('ai:agent_run'),
    asyncHandler(async (req, res) => {
      const result = await agentService.cancelAgentRun(req.auth!, param(req, 'runId'));
      return sendSuccess(res, result);
    })
  );

  // Controlled MCP Tool Adapter
  router.get('/mcp/tools', requireAuth, (req, res) => {
    const allowed = MCP_TOOLS.filter((t) => t.allowedRoles.includes(req.auth!.role));
    return sendSuccess(res, allowed);
  });

  router.post(
    '/mcp',
    requireAuth,
    asyncHandler(async (req, res) => {
      const result = await handleMcpJsonRpc(req.auth!, req.body);
      return res.json(result);
    })
  );

  // ==================== ADMIN & OBSERVABILITY ====================
  router.get(
    '/admin/users',
    requireAuth,
    requirePermission('admin:users'),
    asyncHandler(async (req, res) => {
      const data = await adminService.listOrgUsersAndTeams(req.auth!);
      return sendSuccess(res, data);
    })
  );

  router.patch(
    '/admin/users/:id/role',
    requireAuth,
    requirePermission('admin:users'),
    asyncHandler(async (req, res) => {
      const body = z.object({ role: z.nativeEnum(PrismaUserRole) }).parse(req.body);
      const updated = await adminService.updateUserRole(req.auth!, param(req, 'id'), body.role);
      return sendSuccess(res, updated);
    })
  );

  router.get(
    '/admin/custom-fields',
    requireAuth,
    asyncHandler(async (req, res) => {
      const fields = await adminService.listCustomFields(req.auth!);
      return sendSuccess(res, fields);
    })
  );

  router.post(
    '/admin/custom-fields',
    requireAuth,
    requirePermission('admin:custom_fields'),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          entityType: z.enum(['LEAD', 'CONTACT', 'COMPANY', 'OPPORTUNITY']),
          fieldKey: z.string().regex(/^[a-z0-9_]+$/).max(60),
          label: z.string().min(2).max(100),
          fieldType: z.enum(['TEXT', 'NUMBER', 'BOOLEAN', 'DATE', 'SELECT']),
          options: z.array(z.string()).optional(),
          isRequired: z.boolean().default(false),
        })
        .parse(req.body);
      const field = await adminService.createCustomField(req.auth!, body);
      return sendSuccess(res, field, 201);
    })
  );

  router.get(
    '/admin/audit-logs',
    requireAuth,
    requirePermission('admin:audit'),
    asyncHandler(async (req, res) => {
      const logs = await adminService.listAuditLogs(req.auth!, Number(req.query.limit || 50));
      return sendSuccess(res, logs);
    })
  );

  router.get(
    '/admin/observability',
    requireAuth,
    requirePermission('admin:ai_ops'),
    asyncHandler(async (req, res) => {
      const snapshot = await adminService.getObservabilitySnapshot(req.auth!);
      return sendSuccess(res, snapshot);
    })
  );

  router.post(
    '/admin/ai/kill-switch',
    requireAuth,
    requirePermission('admin:ai_ops'),
    asyncHandler(async (req, res) => {
      const body = z.object({ enabled: z.boolean(), reason: z.string().max(400).optional() }).parse(req.body);
      const flag = await adminService.toggleAiKillSwitch(req.auth!, body.enabled, body.reason);
      return sendSuccess(res, flag);
    })
  );

  router.post(
    '/admin/ai/prompts/rollback',
    requireAuth,
    requirePermission('admin:ai_ops'),
    asyncHandler(async (req, res) => {
      const body = z.object({ promptKey: z.string().min(1), version: z.number().int().min(1) }).parse(req.body);
      const prompt = await adminService.rollbackPromptVersion(req.auth!, body.promptKey, body.version);
      return sendSuccess(res, prompt);
    })
  );

  return router;
}
