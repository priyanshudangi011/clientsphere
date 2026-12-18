import { z } from 'zod';
import { SUPPORTED_CURRENCIES } from './currency.js';

export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(200).optional(),
  sortBy: z.string().trim().max(60).optional(),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export const LoginSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(128),
});

export const CreateLeadSchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(255),
  phone: z.string().trim().max(40).optional().nullable(),
  companyName: z.string().trim().max(200).optional().nullable(),
  jobTitle: z.string().trim().max(150).optional().nullable(),
  sourceCode: z.string().trim().max(60).optional(),
  campaignName: z.string().trim().max(150).optional().nullable(),
  estimatedValueMinor: z.number().int().min(0).optional(),
  currency: z.enum(SUPPORTED_CURRENCIES).default('USD'),
  notes: z.string().trim().max(4000).optional().nullable(),
});

export const ConvertLeadSchema = z.object({
  createOpportunity: z.boolean().default(true),
  opportunityTitle: z.string().trim().min(2).max(200).optional(),
  amountMinor: z.number().int().min(0).optional(),
  currency: z.enum(SUPPORTED_CURRENCIES).default('USD'),
  expectedCloseDate: z.string().datetime().optional(),
  existingCompanyId: z.string().uuid().optional().nullable(),
});

export const CreateContactSchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(255),
  phone: z.string().trim().max(40).optional().nullable(),
  jobTitle: z.string().trim().max(150).optional().nullable(),
  department: z.string().trim().max(100).optional().nullable(),
  companyIds: z.array(z.string().uuid()).optional(),
  primaryCompanyId: z.string().uuid().optional().nullable(),
  roleAtCompany: z.string().trim().max(120).optional().nullable(),
});

export const CreateCompanySchema = z.object({
  name: z.string().trim().min(1).max(200),
  domain: z.string().trim().max(200).optional().nullable(),
  industry: z.string().trim().max(120).optional().nullable(),
  employeeCount: z.number().int().min(1).optional().nullable(),
  annualRevenueMinor: z.number().int().min(0).optional().nullable(),
  currency: z.enum(SUPPORTED_CURRENCIES).default('USD'),
  country: z.string().trim().max(100).optional().nullable(),
  website: z.string().trim().max(300).optional().nullable(),
});

export const CreateOpportunitySchema = z.object({
  title: z.string().trim().min(2).max(200),
  companyId: z.string().uuid(),
  primaryContactId: z.string().uuid().optional().nullable(),
  pipelineId: z.string().uuid().optional(),
  stageId: z.string().uuid().optional(),
  amountMinor: z.number().int().min(0),
  currency: z.enum(SUPPORTED_CURRENCIES).default('USD'),
  probability: z.number().int().min(0).max(100).optional(),
  expectedCloseDate: z.string().datetime(),
  nextAction: z.string().trim().max(300).optional().nullable(),
  description: z.string().trim().max(4000).optional().nullable(),
});

export const MoveOpportunityStageSchema = z.object({
  targetStageId: z.string().uuid(),
  version: z.number().int().min(1),
  reason: z.string().trim().max(500).optional().nullable(),
  lossReason: z.string().trim().max(500).optional().nullable(),
});

export const UpdateOpportunitySchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  amountMinor: z.number().int().min(0).optional(),
  currency: z.enum(SUPPORTED_CURRENCIES).optional(),
  probability: z.number().int().min(0).max(100).optional(),
  expectedCloseDate: z.string().datetime().optional(),
  nextAction: z.string().trim().max(300).optional().nullable(),
  description: z.string().trim().max(4000).optional().nullable(),
  version: z.number().int().min(1),
});

export const CreateTaskSchema = z.object({
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(2000).optional().nullable(),
  dueAt: z.string().datetime(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
  leadId: z.string().uuid().optional().nullable(),
  contactId: z.string().uuid().optional().nullable(),
  opportunityId: z.string().uuid().optional().nullable(),
  assigneeId: z.string().uuid().optional(),
});

export const CreateActivitySchema = z.object({
  type: z.enum(['CALL', 'EMAIL', 'MEETING', 'NOTE', 'DEMO', 'SUPPORT_TICKET']),
  subject: z.string().trim().min(2).max(200),
  body: z.string().trim().max(5000),
  direction: z.enum(['INBOUND', 'OUTBOUND', 'INTERNAL']).default('OUTBOUND'),
  occurredAt: z.string().datetime().optional(),
  leadId: z.string().uuid().optional().nullable(),
  contactId: z.string().uuid().optional().nullable(),
  companyId: z.string().uuid().optional().nullable(),
  opportunityId: z.string().uuid().optional().nullable(),
});

export const AutomationRuleSchema = z.object({
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).optional().nullable(),
  triggerEvent: z.enum([
    'LEAD_CREATED',
    'LEAD_SCORE_CHANGED',
    'OPPORTUNITY_STAGE_CHANGED',
    'TASK_OVERDUE',
    'FOLLOW_UP_DUE',
    'OPPORTUNITY_INACTIVE',
    'IMPORT_COMPLETED',
  ]),
  conditions: z.array(
    z.object({
      field: z.string().min(1).max(80),
      operator: z.enum(['eq', 'neq', 'gte', 'lte', 'contains', 'in']),
      value: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]),
    })
  ),
  actions: z.array(
    z.object({
      type: z.enum([
        'CREATE_FOLLOWUP_TASK',
        'ASSIGN_LEAD',
        'SEND_NOTIFICATION',
        'SCHEDULE_DELAYED_ACTION',
        'DRAFT_SANDBOX_EMAIL',
        'ESCALATE_OPPORTUNITY',
      ]),
      config: z.record(z.unknown()),
      delayMinutes: z.number().int().min(0).max(10080).optional(),
    })
  ).min(1),
  isActive: z.boolean().default(true),
});

export const AiChatRequestSchema = z.object({
  conversationId: z.string().uuid().optional(),
  message: z.string().trim().min(1).max(4000),
  contextType: z.enum(['GENERAL', 'CONTACT', 'OPPORTUNITY', 'LEAD', 'FORECAST']).default('GENERAL'),
  contextEntityId: z.string().uuid().optional(),
});

export const AgentRunRequestSchema = z.object({
  opportunityId: z.string().uuid(),
  goal: z.string().trim().min(3).max(1000),
});

export const AgentApprovalDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  comment: z.string().trim().max(1000).optional(),
});
