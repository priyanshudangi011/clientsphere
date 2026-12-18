import { prisma, CollaboratorRole } from '@clientsphere/database';
import { ErrorCode, UserRole } from '@clientsphere/shared';
import { AppError } from '../lib/errors.js';
import { AuthContext } from '../middleware/auth.js';
import { writeAuditLog, writeOutboxEvent } from './auditService.js';

/**
 * Checks whether the current user is authorized to view or mutate an Opportunity:
 * - CRM_ADMIN and SALES_MANAGER have org-wide / team-oversight access.
 * - SALES_REP may access only if they are the owner OR an explicit OpportunityCollaborator.
 * - SUPPORT_USER and MARKETING_USER cannot view or edit opportunities.
 */
async function assertOpportunityAccess(
  auth: AuthContext,
  opportunityId: string,
  requireEdit = false
) {
  if (auth.role === UserRole.SUPPORT_USER || auth.role === UserRole.MARKETING_USER) {
    throw new AppError(403, ErrorCode.FORBIDDEN, 'Your role does not have access to sales opportunities');
  }

  const opp = await prisma.opportunity.findFirst({
    where: { id: opportunityId, organizationId: auth.organizationId },
    include: {
      stage: true,
      company: { select: { id: true, name: true, industry: true } },
      primaryContact: { select: { id: true, firstName: true, lastName: true, email: true } },
      owner: { select: { id: true, firstName: true, lastName: true, email: true } },
      collaborators: {
        include: { user: { select: { id: true, firstName: true, lastName: true, email: true, role: true } } },
      },
    },
  });

  if (!opp) {
    throw new AppError(404, ErrorCode.NOT_FOUND, 'Opportunity not found');
  }

  if (auth.role === UserRole.CRM_ADMIN || auth.role === UserRole.SALES_MANAGER) {
    return opp;
  }

  const isOwner = opp.ownerId === auth.userId;
  const collab = opp.collaborators.find((c) => c.userId === auth.userId);
  if (!isOwner && !collab) {
    throw new AppError(
      403,
      ErrorCode.FORBIDDEN,
      'You are neither the owner nor an authorized collaborator on this opportunity'
    );
  }
  if (requireEdit && !isOwner && collab && !collab.canEdit) {
    throw new AppError(403, ErrorCode.FORBIDDEN, 'Collaborator does not have edit permission');
  }
  return opp;
}

export async function listPipelines(auth: AuthContext) {
  return prisma.pipeline.findMany({
    where: { organizationId: auth.organizationId, isActive: true },
    include: { stages: { orderBy: { orderIndex: 'asc' } } },
    orderBy: { isDefault: 'desc' },
  });
}

export async function listOpportunities(
  auth: AuthContext,
  query: { page: number; pageSize: number; search?: string; stageId?: string; teamId?: string }
) {
  if (auth.role === UserRole.SUPPORT_USER || auth.role === UserRole.MARKETING_USER) {
    throw new AppError(403, ErrorCode.FORBIDDEN, 'Opportunities are restricted for your role');
  }

  const where: Record<string, unknown> = {
    organizationId: auth.organizationId,
  };

  if (auth.role === UserRole.SALES_REP) {
    where.OR = [
      { ownerId: auth.userId },
      { collaborators: { some: { userId: auth.userId } } },
    ];
  }

  if (query.stageId) where.stageId = query.stageId;
  if (query.teamId) where.teamId = query.teamId;
  if (query.search) {
    where.AND = [
      {
        OR: [
          { title: { contains: query.search, mode: 'insensitive' } },
          { company: { name: { contains: query.search, mode: 'insensitive' } } },
        ],
      },
    ];
  }

  const [items, total] = await Promise.all([
    prisma.opportunity.findMany({
      where,
      include: {
        stage: true,
        company: { select: { id: true, name: true, industry: true } },
        primaryContact: { select: { id: true, firstName: true, lastName: true, email: true } },
        owner: { select: { id: true, firstName: true, lastName: true, email: true } },
        collaborators: {
          include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
        },
        team: { select: { id: true, name: true, code: true } },
      },
      orderBy: [{ updatedAt: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.opportunity.count({ where }),
  ]);

  return {
    items,
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}

export async function getOpportunityDetail(auth: AuthContext, opportunityId: string) {
  const opp = await assertOpportunityAccess(auth, opportunityId, false);
  const [stageHistory, activities, tasks, notes] = await Promise.all([
    prisma.opportunityStageHistory.findMany({
      where: { organizationId: auth.organizationId, opportunityId },
      include: {
        fromStage: { select: { id: true, name: true, slug: true } },
        toStage: { select: { id: true, name: true, slug: true } },
      },
      orderBy: { changedAt: 'desc' },
    }),
    prisma.activity.findMany({
      where: { organizationId: auth.organizationId, opportunityId },
      include: { user: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: { occurredAt: 'desc' },
      take: 30,
    }),
    prisma.task.findMany({
      where: { organizationId: auth.organizationId, opportunityId },
      include: { assignee: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: { dueAt: 'asc' },
    }),
    prisma.note.findMany({
      where: { organizationId: auth.organizationId, opportunityId },
      include: { author: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  return { ...opp, stageHistory, activities, tasks, notes };
}

export async function createOpportunity(
  auth: AuthContext,
  input: {
    title: string;
    companyId: string;
    primaryContactId?: string | null;
    pipelineId?: string;
    stageId?: string;
    amountMinor: number;
    currency: string;
    probability?: number;
    expectedCloseDate: string;
    nextAction?: string | null;
    description?: string | null;
  },
  correlationId?: string
) {
  const company = await prisma.company.findFirst({
    where: { id: input.companyId, organizationId: auth.organizationId, isMerged: false },
  });
  if (!company) throw new AppError(404, ErrorCode.NOT_FOUND, 'Company not found in organization');

  if (input.primaryContactId) {
    const contact = await prisma.contact.findFirst({
      where: { id: input.primaryContactId, organizationId: auth.organizationId, isMerged: false },
    });
    if (!contact) throw new AppError(404, ErrorCode.NOT_FOUND, 'Primary contact not found in organization');
  }

  const pipeline = input.pipelineId
    ? await prisma.pipeline.findFirst({
        where: { id: input.pipelineId, organizationId: auth.organizationId, isActive: true },
        include: { stages: { orderBy: { orderIndex: 'asc' } } },
      })
    : await prisma.pipeline.findFirst({
        where: { organizationId: auth.organizationId, isDefault: true, isActive: true },
        include: { stages: { orderBy: { orderIndex: 'asc' } } },
      });

  if (!pipeline || pipeline.stages.length === 0) {
    throw new AppError(400, ErrorCode.VALIDATION_ERROR, 'Pipeline or stages not configured');
  }

  const stage = input.stageId
    ? pipeline.stages.find((s) => s.id === input.stageId)
    : pipeline.stages[0];
  if (!stage) throw new AppError(400, ErrorCode.VALIDATION_ERROR, 'Invalid stage for pipeline');

  return prisma.$transaction(async (tx) => {
    const opp = await tx.opportunity.create({
      data: {
        organizationId: auth.organizationId,
        teamId: auth.teamIds[0] ?? null,
        ownerId: auth.userId,
        companyId: company.id,
        primaryContactId: input.primaryContactId ?? null,
        pipelineId: pipeline.id,
        stageId: stage.id,
        title: input.title,
        description: input.description ?? null,
        amountMinor: BigInt(input.amountMinor),
        currency: input.currency,
        probability: input.probability ?? stage.probability,
        expectedCloseDate: new Date(input.expectedCloseDate),
        nextAction: input.nextAction ?? 'Confirm discovery call',
        approvalRequired: input.amountMinor >= 25_000_000,
      },
      include: { stage: true, company: { select: { id: true, name: true } } },
    });

    await tx.opportunityStageHistory.create({
      data: {
        organizationId: auth.organizationId,
        opportunityId: opp.id,
        fromStageId: null,
        toStageId: stage.id,
        changedById: auth.userId,
        reason: 'Created opportunity',
      },
    });

    await writeAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'OPPORTUNITY_CREATED',
      entityType: 'Opportunity',
      entityId: opp.id,
      correlationId,
      afterState: { title: opp.title, amountMinor: Number(opp.amountMinor), stage: stage.slug },
    });

    return opp;
  });
}

/**
 * Optimistic concurrency controlled update (returns HTTP 409 Conflict with latest serverRecord on stale version).
 */
export async function updateOpportunity(
  auth: AuthContext,
  opportunityId: string,
  input: {
    title?: string;
    amountMinor?: number;
    currency?: string;
    probability?: number;
    expectedCloseDate?: string;
    nextAction?: string | null;
    description?: string | null;
    version: number;
  },
  correlationId?: string
) {
  const existing = await assertOpportunityAccess(auth, opportunityId, true);

  if (existing.version !== input.version) {
    throw new AppError(
      409,
      ErrorCode.STALE_VERSION,
      `Conflict: opportunity was modified (client version ${input.version}, server version ${existing.version}).`,
      { serverRecord: existing }
    );
  }

  return prisma.$transaction(async (tx) => {
    const result = await tx.opportunity.updateMany({
      where: {
        id: opportunityId,
        organizationId: auth.organizationId,
        version: input.version,
      },
      data: {
        title: input.title ?? existing.title,
        amountMinor: input.amountMinor !== undefined ? BigInt(input.amountMinor) : existing.amountMinor,
        currency: input.currency ?? existing.currency,
        probability: input.probability ?? existing.probability,
        expectedCloseDate: input.expectedCloseDate
          ? new Date(input.expectedCloseDate)
          : existing.expectedCloseDate,
        nextAction: input.nextAction !== undefined ? input.nextAction : existing.nextAction,
        description: input.description !== undefined ? input.description : existing.description,
        version: { increment: 1 },
      },
    });

    if (result.count === 0) {
      const latest = await tx.opportunity.findUnique({ where: { id: opportunityId }, include: { stage: true } });
      throw new AppError(409, ErrorCode.STALE_VERSION, 'Concurrent update conflict detected', {
        serverRecord: latest,
      });
    }

    const updated = await tx.opportunity.findUniqueOrThrow({
      where: { id: opportunityId },
      include: { stage: true, company: { select: { id: true, name: true } }, owner: { select: { id: true, firstName: true, lastName: true } } },
    });

    await writeAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'OPPORTUNITY_UPDATED',
      entityType: 'Opportunity',
      entityId: opportunityId,
      correlationId,
      beforeState: { version: existing.version, title: existing.title, amountMinor: Number(existing.amountMinor) },
      afterState: { version: updated.version, title: updated.title, amountMinor: Number(updated.amountMinor) },
    });

    return updated;
  });
}

/**
 * Validates server-side stage transitions, enforces optimistic concurrency (HTTP 409),
 * records OpportunityStageHistory, AuditLog, and OutboxEvent.
 */
export async function moveOpportunityStage(
  auth: AuthContext,
  opportunityId: string,
  input: {
    targetStageId: string;
    version: number;
    reason?: string | null;
    lossReason?: string | null;
  },
  correlationId?: string
) {
  const existing = await assertOpportunityAccess(auth, opportunityId, true);

  if (existing.version !== input.version) {
    throw new AppError(
      409,
      ErrorCode.STALE_VERSION,
      `Stage move rejected due to stale version (yours: ${input.version}, server: ${existing.version}).`,
      { serverRecord: existing }
    );
  }

  const targetStage = await prisma.pipelineStage.findFirst({
    where: {
      id: input.targetStageId,
      organizationId: auth.organizationId,
      pipelineId: existing.pipelineId,
    },
  });
  if (!targetStage) {
    throw new AppError(400, ErrorCode.VALIDATION_ERROR, 'Target stage does not belong to this opportunity pipeline');
  }

  // Server-side transition rule: reopening closed-won/closed-lost requires Sales Manager or CRM Admin
  if (
    (existing.stage.isClosedWon || existing.stage.isClosedLost) &&
    !targetStage.isClosedWon &&
    !targetStage.isClosedLost &&
    auth.role === UserRole.SALES_REP
  ) {
    throw new AppError(
      403,
      ErrorCode.FORBIDDEN,
      'Reopening a closed opportunity requires Sales Manager or CRM Admin authorization'
    );
  }

  if (targetStage.isClosedLost && !input.lossReason && !existing.lossReason) {
    throw new AppError(400, ErrorCode.VALIDATION_ERROR, 'A lossReason is required when moving to Closed Lost');
  }

  return prisma.$transaction(async (tx) => {
    const updateRes = await tx.opportunity.updateMany({
      where: {
        id: opportunityId,
        organizationId: auth.organizationId,
        version: input.version,
      },
      data: {
        stageId: targetStage.id,
        probability: targetStage.probability,
        closedAt: targetStage.isClosedWon || targetStage.isClosedLost ? new Date() : null,
        lossReason: targetStage.isClosedLost ? input.lossReason || existing.lossReason : null,
        lastActivityAt: new Date(),
        version: { increment: 1 },
      },
    });

    if (updateRes.count === 0) {
      const latest = await tx.opportunity.findUnique({ where: { id: opportunityId }, include: { stage: true } });
      throw new AppError(409, ErrorCode.STALE_VERSION, 'Concurrent stage transition conflict', {
        serverRecord: latest,
      });
    }

    const updated = await tx.opportunity.findUniqueOrThrow({
      where: { id: opportunityId },
      include: {
        stage: true,
        company: { select: { id: true, name: true } },
        owner: { select: { id: true, firstName: true, lastName: true } },
      },
    });

    const durationHours = Math.max(
      1,
      Math.round((Date.now() - existing.updatedAt.getTime()) / (1000 * 60 * 60))
    );

    await tx.opportunityStageHistory.create({
      data: {
        organizationId: auth.organizationId,
        opportunityId: opportunityId,
        fromStageId: existing.stageId,
        toStageId: targetStage.id,
        changedById: auth.userId,
        reason: input.reason ?? `Moved from ${existing.stage.name} to ${targetStage.name}`,
        durationHours,
      },
    });

    await writeAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'OPPORTUNITY_STAGE_MOVED',
      entityType: 'Opportunity',
      entityId: opportunityId,
      correlationId,
      beforeState: { stageId: existing.stageId, stageName: existing.stage.name, version: existing.version },
      afterState: { stageId: targetStage.id, stageName: targetStage.name, version: updated.version },
    });

    await writeOutboxEvent(tx, {
      organizationId: auth.organizationId,
      aggregateType: 'Opportunity',
      aggregateId: opportunityId,
      eventType: 'OPPORTUNITY_STAGE_CHANGED',
      payload: {
        opportunityId,
        ownerId: updated.ownerId,
        fromStage: existing.stage.slug,
        toStage: targetStage.slug,
        amountMinor: Number(updated.amountMinor),
      },
    });

    return updated;
  });
}

export async function addOpportunityCollaborator(
  auth: AuthContext,
  opportunityId: string,
  userId: string,
  role: CollaboratorRole = CollaboratorRole.CO_SELLER,
  canEdit = true
) {
  const opp = await assertOpportunityAccess(auth, opportunityId, true);
  const collaborator = await prisma.user.findFirst({
    where: { id: userId, organizationId: auth.organizationId, isActive: true },
  });
  if (!collaborator) {
    throw new AppError(404, ErrorCode.NOT_FOUND, 'Collaborator user not found in organization');
  }

  return prisma.$transaction(async (tx) => {
    const added = await tx.opportunityCollaborator.upsert({
      where: { opportunityId_userId: { opportunityId: opp.id, userId: collaborator.id } },
      update: { role, canEdit },
      create: {
        organizationId: auth.organizationId,
        opportunityId: opp.id,
        userId: collaborator.id,
        role,
        canEdit,
      },
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true, role: true } } },
    });

    await writeAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'OPPORTUNITY_COLLABORATOR_ADDED',
      entityType: 'Opportunity',
      entityId: opp.id,
      afterState: { collaboratorId: collaborator.id, role, canEdit },
    });

    return added;
  });
}
