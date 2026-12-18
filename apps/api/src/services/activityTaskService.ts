import { prisma, TaskStatus, ActivityType, ActivityDirection, TaskPriority } from '@clientsphere/database';
import { ErrorCode, UserRole } from '@clientsphere/shared';
import { AppError } from '../lib/errors.js';
import { AuthContext } from '../middleware/auth.js';
import { writeAuditLog } from './auditService.js';

export async function listActivities(
  auth: AuthContext,
  query: { page: number; pageSize: number; contactId?: string; opportunityId?: string }
) {
  const where: Record<string, unknown> = { organizationId: auth.organizationId };
  if (query.contactId) where.contactId = query.contactId;
  if (query.opportunityId) where.opportunityId = query.opportunityId;

  const [items, total] = await Promise.all([
    prisma.activity.findMany({
      where,
      include: {
        user: { select: { id: true, firstName: true, lastName: true } },
        contact: { select: { id: true, firstName: true, lastName: true } },
        company: { select: { id: true, name: true } },
        opportunity: { select: { id: true, title: true } },
      },
      orderBy: { occurredAt: 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.activity.count({ where }),
  ]);

  return {
    items,
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}

export async function createActivity(
  auth: AuthContext,
  input: {
    type: ActivityType;
    subject: string;
    body: string;
    direction: ActivityDirection;
    occurredAt?: string;
    leadId?: string | null;
    contactId?: string | null;
    companyId?: string | null;
    opportunityId?: string | null;
  }
) {
  const activity = await prisma.activity.create({
    data: {
      organizationId: auth.organizationId,
      userId: auth.userId,
      type: input.type,
      direction: input.direction,
      subject: input.subject,
      body: input.body,
      occurredAt: input.occurredAt ? new Date(input.occurredAt) : new Date(),
      leadId: input.leadId ?? null,
      contactId: input.contactId ?? null,
      companyId: input.companyId ?? null,
      opportunityId: input.opportunityId ?? null,
    },
  });

  if (input.opportunityId) {
    await prisma.opportunity.updateMany({
      where: { id: input.opportunityId, organizationId: auth.organizationId },
      data: { lastActivityAt: new Date() },
    });
  }

  return activity;
}

export async function listTasks(
  auth: AuthContext,
  query: { page: number; pageSize: number; status?: string; mineOnly?: boolean }
) {
  const where: Record<string, unknown> = { organizationId: auth.organizationId };
  if (query.status) where.status = query.status;
  if (query.mineOnly || auth.role === UserRole.SALES_REP || auth.role === UserRole.SUPPORT_USER) {
    where.assigneeId = auth.userId;
  }

  const [items, total] = await Promise.all([
    prisma.task.findMany({
      where,
      include: {
        assignee: { select: { id: true, firstName: true, lastName: true } },
        contact: { select: { id: true, firstName: true, lastName: true } },
        opportunity: { select: { id: true, title: true } },
      },
      orderBy: [{ status: 'asc' }, { dueAt: 'asc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.task.count({ where }),
  ]);

  return {
    items,
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}

export async function createTask(
  auth: AuthContext,
  input: {
    title: string;
    description?: string | null;
    dueAt: string;
    priority: TaskPriority;
    leadId?: string | null;
    contactId?: string | null;
    opportunityId?: string | null;
    assigneeId?: string;
  }
) {
  const assigneeId = input.assigneeId || auth.userId;
  const assignee = await prisma.user.findFirst({
    where: { id: assigneeId, organizationId: auth.organizationId, isActive: true },
  });
  if (!assignee) throw new AppError(404, ErrorCode.NOT_FOUND, 'Task assignee not found in organization');

  return prisma.task.create({
    data: {
      organizationId: auth.organizationId,
      assigneeId,
      createdById: auth.userId,
      leadId: input.leadId ?? null,
      contactId: input.contactId ?? null,
      opportunityId: input.opportunityId ?? null,
      title: input.title,
      description: input.description ?? null,
      priority: input.priority,
      dueAt: new Date(input.dueAt),
    },
  });
}

export async function updateTaskStatus(auth: AuthContext, taskId: string, status: TaskStatus) {
  const task = await prisma.task.findFirst({
    where: { id: taskId, organizationId: auth.organizationId },
  });
  if (!task) throw new AppError(404, ErrorCode.NOT_FOUND, 'Task not found');
  if (
    auth.role !== UserRole.CRM_ADMIN &&
    auth.role !== UserRole.SALES_MANAGER &&
    task.assigneeId !== auth.userId
  ) {
    throw new AppError(403, ErrorCode.FORBIDDEN, 'Cannot update tasks assigned to other users');
  }

  return prisma.task.update({
    where: { id: task.id },
    data: {
      status,
      completedAt: status === TaskStatus.COMPLETED ? new Date() : null,
    },
  });
}

export async function createNote(
  auth: AuthContext,
  input: {
    content: string;
    isInternal?: boolean;
    leadId?: string | null;
    contactId?: string | null;
    companyId?: string | null;
    opportunityId?: string | null;
  }
) {
  return prisma.note.create({
    data: {
      organizationId: auth.organizationId,
      authorId: auth.userId,
      content: input.content,
      isInternal: input.isInternal ?? false,
      leadId: input.leadId ?? null,
      contactId: input.contactId ?? null,
      companyId: input.companyId ?? null,
      opportunityId: input.opportunityId ?? null,
    },
    include: { author: { select: { id: true, firstName: true, lastName: true } } },
  });
}

export async function listNotifications(auth: AuthContext) {
  return prisma.notification.findMany({
    where: { organizationId: auth.organizationId, userId: auth.userId },
    orderBy: { createdAt: 'desc' },
    take: 30,
  });
}

export async function markNotificationRead(auth: AuthContext, notificationId: string) {
  return prisma.notification.updateMany({
    where: { id: notificationId, organizationId: auth.organizationId, userId: auth.userId },
    data: { isRead: true, readAt: new Date() },
  });
}

export async function globalSearch(auth: AuthContext, q: string) {
  const term = q.trim();
  if (!term) return { leads: [], contacts: [], companies: [], opportunities: [] };

  const canSeeLeads = auth.role !== UserRole.SUPPORT_USER;
  const canSeeOpps = auth.role !== UserRole.SUPPORT_USER && auth.role !== UserRole.MARKETING_USER;

  const [leads, contacts, companies, opportunities] = await Promise.all([
    canSeeLeads
      ? prisma.lead.findMany({
          where: {
            organizationId: auth.organizationId,
            OR: [
              { firstName: { contains: term, mode: 'insensitive' } },
              { lastName: { contains: term, mode: 'insensitive' } },
              { email: { contains: term, mode: 'insensitive' } },
              { companyName: { contains: term, mode: 'insensitive' } },
            ],
          },
          select: { id: true, firstName: true, lastName: true, email: true, companyName: true, status: true },
          take: 5,
        })
      : Promise.resolve([]),
    prisma.contact.findMany({
      where: {
        organizationId: auth.organizationId,
        isMerged: false,
        OR: [
          { firstName: { contains: term, mode: 'insensitive' } },
          { lastName: { contains: term, mode: 'insensitive' } },
          { email: { contains: term, mode: 'insensitive' } },
        ],
      },
      select: { id: true, firstName: true, lastName: true, email: true, jobTitle: true },
      take: 5,
    }),
    prisma.company.findMany({
      where: {
        organizationId: auth.organizationId,
        isMerged: false,
        OR: [
          { name: { contains: term, mode: 'insensitive' } },
          { industry: { contains: term, mode: 'insensitive' } },
        ],
      },
      select: { id: true, name: true, industry: true, country: true },
      take: 5,
    }),
    canSeeOpps
      ? prisma.opportunity.findMany({
          where: {
            organizationId: auth.organizationId,
            ...(auth.role === UserRole.SALES_REP
              ? { OR: [{ ownerId: auth.userId }, { collaborators: { some: { userId: auth.userId } } }] }
              : {}),
            title: { contains: term, mode: 'insensitive' },
          },
          select: { id: true, title: true, amountMinor: true, currency: true },
          take: 5,
        })
      : Promise.resolve([]),
  ]);

  return { leads, contacts, companies, opportunities };
}

export async function getDashboardOverview(auth: AuthContext) {
  const orgId = auth.organizationId;

  const [leadCount, contactCount, companyCount, openTasksCount, recentActivities] = await Promise.all([
    prisma.lead.count({ where: { organizationId: orgId } }),
    prisma.contact.count({ where: { organizationId: orgId, isMerged: false } }),
    prisma.company.count({ where: { organizationId: orgId, isMerged: false } }),
    prisma.task.count({
      where: {
        organizationId: orgId,
        status: { in: [TaskStatus.OPEN, TaskStatus.IN_PROGRESS] },
        ...(auth.role === UserRole.SALES_REP || auth.role === UserRole.SUPPORT_USER
          ? { assigneeId: auth.userId }
          : {}),
      },
    }),
    prisma.activity.findMany({
      where: { organizationId: orgId },
      include: { user: { select: { firstName: true, lastName: true } } },
      orderBy: { occurredAt: 'desc' },
      take: 8,
    }),
  ]);

  const oppWhere: Record<string, unknown> = { organizationId: orgId };
  if (auth.role === UserRole.SALES_REP) {
    oppWhere.OR = [{ ownerId: auth.userId }, { collaborators: { some: { userId: auth.userId } } }];
  }

  const canSeePipeline = auth.role !== UserRole.SUPPORT_USER && auth.role !== UserRole.MARKETING_USER;
  const opps = canSeePipeline
    ? await prisma.opportunity.findMany({
        where: oppWhere,
        include: { stage: true },
      })
    : [];

  // Aggregate by currency so USD and EUR are never blindly summed together
  const pipelineByCurrency: Record<string, { openMinor: number; weightedMinor: number; wonMinor: number; count: number }> = {};
  const stageBreakdownMap: Record<string, { stageName: string; count: number; amountMinor: number; colorHex: string }> = {};

  for (const opp of opps) {
    const cur = opp.currency;
    if (!pipelineByCurrency[cur]) {
      pipelineByCurrency[cur] = { openMinor: 0, weightedMinor: 0, wonMinor: 0, count: 0 };
    }
    const amt = Number(opp.amountMinor);
    pipelineByCurrency[cur].count += 1;
    if (opp.stage.isClosedWon) {
      pipelineByCurrency[cur].wonMinor += amt;
    } else if (!opp.stage.isClosedLost) {
      pipelineByCurrency[cur].openMinor += amt;
      pipelineByCurrency[cur].weightedMinor += Math.round((amt * opp.probability) / 100);
    }

    if (!stageBreakdownMap[opp.stage.id]) {
      stageBreakdownMap[opp.stage.id] = {
        stageName: opp.stage.name,
        count: 0,
        amountMinor: 0,
        colorHex: opp.stage.colorHex,
      };
    }
    stageBreakdownMap[opp.stage.id].count += 1;
    stageBreakdownMap[opp.stage.id].amountMinor += amt;
  }

  const leadsBySource = await prisma.lead.groupBy({
    by: ['segment'],
    where: { organizationId: orgId },
    _count: { _all: true },
  });

  const duplicatePendingCount = await prisma.duplicateCandidate.count({
    where: { organizationId: orgId, status: 'PENDING' },
  });

  await writeAuditLog(prisma, {
    organizationId: orgId,
    actorId: auth.userId,
    actorRole: auth.role,
    action: 'DASHBOARD_VIEWED',
    entityType: 'Organization',
    entityId: orgId,
  });

  return {
    role: auth.role,
    kpis: {
      leadCount,
      contactCount,
      companyCount,
      openTasksCount,
      opportunityCount: opps.length,
      duplicatePendingCount,
    },
    pipelineByCurrency,
    stageBreakdown: Object.values(stageBreakdownMap),
    leadSegments: leadsBySource.map((s) => ({
      segment: s.segment || 'Unassigned',
      count: s._count._all,
    })),
    recentActivities,
  };
}
