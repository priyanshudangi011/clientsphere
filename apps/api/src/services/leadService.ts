import { prisma, LeadStatus } from '@clientsphere/database';
import { ErrorCode, UserRole } from '@clientsphere/shared';
import { AppError } from '../lib/errors.js';
import { AuthContext } from '../middleware/auth.js';
import { writeAuditLog, writeOutboxEvent } from './auditService.js';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizePhone(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  return digits.length > 0 ? digits : null;
}

export function normalizeCompanyName(name?: string | null): string | null {
  if (!name) return null;
  return name
    .trim()
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|corp|corporation|co|plc)\b\.?/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function computeExplainableLeadScore(input: {
  email: string;
  phone?: string | null;
  companyName?: string | null;
  jobTitle?: string | null;
  estimatedValueMinor?: number;
  sourceCode?: string;
}) {
  const factors: Record<string, number> = {
    corporateEmail: /@(gmail|yahoo|hotmail|outlook)\./i.test(input.email) ? 5 : 20,
    titleSeniority: /\b(vp|chief|cro|cto|ceo|director|head)\b/i.test(input.jobTitle || '') ? 25 : 10,
    companyProvided: input.companyName ? 15 : 0,
    phoneProvided: input.phone ? 10 : 0,
    dealValueFit: (input.estimatedValueMinor ?? 0) >= 5000000 ? 20 : 10,
    sourceQuality: input.sourceCode === 'WEB_INBOUND' || input.sourceCode === 'PARTNER_REF' ? 10 : 5,
  };
  const total = Math.min(
    100,
    Object.values(factors).reduce((acc, v) => acc + v, 0)
  );
  return { score: total, factors };
}

export async function listLeads(
  auth: AuthContext,
  query: {
    page: number;
    pageSize: number;
    search?: string;
    status?: string;
    segment?: string;
    ownerId?: string;
  }
) {
  const where: Record<string, unknown> = {
    organizationId: auth.organizationId,
  };

  // Sales Reps see their owned leads or team leads; Managers/Marketing/Admin see org leads
  if (auth.role === UserRole.SALES_REP) {
    where.OR = [
      { ownerId: auth.userId },
      ...(auth.teamIds.length > 0 ? [{ teamId: { in: auth.teamIds } }] : []),
    ];
  }

  if (query.status) where.status = query.status;
  if (query.segment) where.segment = query.segment;
  if (query.ownerId) where.ownerId = query.ownerId;
  if (query.search) {
    where.AND = [
      {
        OR: [
          { firstName: { contains: query.search, mode: 'insensitive' } },
          { lastName: { contains: query.search, mode: 'insensitive' } },
          { email: { contains: query.search, mode: 'insensitive' } },
          { companyName: { contains: query.search, mode: 'insensitive' } },
        ],
      },
    ];
  }

  const [items, total] = await Promise.all([
    prisma.lead.findMany({
      where,
      include: {
        owner: { select: { id: true, firstName: true, lastName: true, email: true } },
        source: { select: { id: true, code: true, name: true, channel: true } },
        team: { select: { id: true, name: true, code: true } },
      },
      orderBy: [{ score: 'desc' }, { createdAt: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.lead.count({ where }),
  ]);

  return {
    items,
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}

export async function createLead(
  auth: AuthContext,
  data: {
    firstName: string;
    lastName: string;
    email: string;
    phone?: string | null;
    companyName?: string | null;
    jobTitle?: string | null;
    sourceCode?: string;
    campaignName?: string | null;
    estimatedValueMinor?: number;
    currency: string;
    notes?: string | null;
  },
  correlationId?: string
) {
  const emailNorm = normalizeEmail(data.email);
  const { score, factors } = computeExplainableLeadScore(data);

  const source = data.sourceCode
    ? await prisma.leadSource.findUnique({
        where: { organizationId_code: { organizationId: auth.organizationId, code: data.sourceCode } },
      })
    : null;

  const lead = await prisma.$transaction(async (tx) => {
    const created = await tx.lead.create({
      data: {
        organizationId: auth.organizationId,
        teamId: auth.teamIds[0] ?? null,
        ownerId: auth.userId,
        sourceId: source?.id ?? null,
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email.trim(),
        normalizedEmail: emailNorm,
        phone: data.phone ?? null,
        normalizedPhone: normalizePhone(data.phone),
        companyName: data.companyName ?? null,
        normalizedCompany: normalizeCompanyName(data.companyName),
        jobTitle: data.jobTitle ?? null,
        status: LeadStatus.NEW,
        score,
        scoreFactors: factors,
        segment: (data.estimatedValueMinor ?? 0) >= 7500000 ? 'Enterprise' : 'Mid-Market',
        campaignName: data.campaignName ?? null,
        estimatedValueMinor: BigInt(data.estimatedValueMinor ?? 0),
        currency: data.currency,
        notes: data.notes ?? null,
      },
      include: {
        owner: { select: { id: true, firstName: true, lastName: true, email: true } },
        source: true,
      },
    });

    await writeAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'LEAD_CREATED',
      entityType: 'Lead',
      entityId: created.id,
      correlationId,
      afterState: { email: created.email, score: created.score },
    });

    await writeOutboxEvent(tx, {
      organizationId: auth.organizationId,
      aggregateType: 'Lead',
      aggregateId: created.id,
      eventType: 'LEAD_CREATED',
      payload: {
        leadId: created.id,
        ownerId: created.ownerId,
        score: created.score,
        sourceCode: data.sourceCode ?? null,
        email: created.email,
      },
    });

    return created;
  });

  return lead;
}

export async function assignLead(
  auth: AuthContext,
  leadId: string,
  ownerId: string,
  teamId?: string,
  correlationId?: string
) {
  const [lead, assignee] = await Promise.all([
    prisma.lead.findFirst({ where: { id: leadId, organizationId: auth.organizationId } }),
    prisma.user.findFirst({ where: { id: ownerId, organizationId: auth.organizationId, isActive: true } }),
  ]);

  if (!lead) throw new AppError(404, ErrorCode.NOT_FOUND, 'Lead not found');
  if (!assignee) throw new AppError(404, ErrorCode.NOT_FOUND, 'Assignee user not found in organization');

  return prisma.$transaction(async (tx) => {
    const updated = await tx.lead.update({
      where: { id: lead.id },
      data: {
        ownerId: assignee.id,
        teamId: teamId ?? lead.teamId,
        version: { increment: 1 },
      },
    });

    await tx.notification.create({
      data: {
        organizationId: auth.organizationId,
        userId: assignee.id,
        title: 'New Lead Assigned',
        body: `${lead.firstName} ${lead.lastName} (${lead.companyName || lead.email}) was assigned to you.`,
        category: 'LEAD_ASSIGNMENT',
        linkUrl: `/leads`,
      },
    });

    await writeAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'LEAD_ASSIGNED',
      entityType: 'Lead',
      entityId: lead.id,
      correlationId,
      beforeState: { ownerId: lead.ownerId },
      afterState: { ownerId: assignee.id },
    });

    return updated;
  });
}

/**
 * Transactional Lead Conversion:
 * Atomically converts a Lead into a Contact, Company (reused or created), ContactCompany link,
 * and optional Opportunity in the initial pipeline stage while preserving full audit history.
 */
export async function convertLead(
  auth: AuthContext,
  leadId: string,
  input: {
    createOpportunity: boolean;
    opportunityTitle?: string;
    amountMinor?: number;
    currency: string;
    expectedCloseDate?: string;
    existingCompanyId?: string | null;
  },
  correlationId?: string
) {
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId: auth.organizationId },
  });
  if (!lead) throw new AppError(404, ErrorCode.NOT_FOUND, 'Lead not found');
  if (lead.status === LeadStatus.CONVERTED) {
    throw new AppError(409, ErrorCode.CONFLICT, 'Lead has already been converted');
  }
  if (auth.role === UserRole.SALES_REP && lead.ownerId && lead.ownerId !== auth.userId) {
    throw new AppError(403, ErrorCode.FORBIDDEN, 'Cannot convert a lead owned by another representative');
  }

  return prisma.$transaction(async (tx) => {
    // 1. Resolve or create Company
    let company = input.existingCompanyId
      ? await tx.company.findFirst({
          where: { id: input.existingCompanyId, organizationId: auth.organizationId, isMerged: false },
        })
      : null;

    if (!company && lead.normalizedCompany) {
      company = await tx.company.findFirst({
        where: {
          organizationId: auth.organizationId,
          normalizedName: lead.normalizedCompany,
          isMerged: false,
        },
      });
    }

    if (!company) {
      const compName = lead.companyName || `${lead.firstName} ${lead.lastName} Account`;
      company = await tx.company.create({
        data: {
          organizationId: auth.organizationId,
          ownerId: lead.ownerId ?? auth.userId,
          name: compName,
          normalizedName: normalizeCompanyName(compName) || compName.toLowerCase(),
          currency: input.currency || lead.currency,
        },
      });
    }

    // 2. Resolve or create Contact (prevent duplicate contact on same normalizedEmail)
    let contact = await tx.contact.findFirst({
      where: {
        organizationId: auth.organizationId,
        normalizedEmail: lead.normalizedEmail,
        isMerged: false,
      },
    });

    if (!contact) {
      contact = await tx.contact.create({
        data: {
          organizationId: auth.organizationId,
          ownerId: lead.ownerId ?? auth.userId,
          firstName: lead.firstName,
          lastName: lead.lastName,
          email: lead.email,
          normalizedEmail: lead.normalizedEmail,
          phone: lead.phone,
          normalizedPhone: lead.normalizedPhone,
          jobTitle: lead.jobTitle,
        },
      });
    }

    // 3. Ensure ContactCompany association
    await tx.contactCompany.upsert({
      where: { contactId_companyId: { contactId: contact.id, companyId: company.id } },
      update: {},
      create: {
        organizationId: auth.organizationId,
        contactId: contact.id,
        companyId: company.id,
        isPrimary: true,
        roleTitle: lead.jobTitle ?? 'Primary Contact',
      },
    });

    // 4. Optional Opportunity creation
    let opportunity = null;
    if (input.createOpportunity) {
      const pipeline = await tx.pipeline.findFirst({
        where: { organizationId: auth.organizationId, isDefault: true, isActive: true },
        include: { stages: { orderBy: { orderIndex: 'asc' } } },
      });
      if (!pipeline || pipeline.stages.length === 0) {
        throw new AppError(400, ErrorCode.VALIDATION_ERROR, 'No active default pipeline configured');
      }
      const firstStage = pipeline.stages[0];
      const oppTitle = input.opportunityTitle || `${company.name} — Qualified Deal`;
      const amount = BigInt(input.amountMinor ?? Number(lead.estimatedValueMinor));

      opportunity = await tx.opportunity.create({
        data: {
          organizationId: auth.organizationId,
          teamId: lead.teamId ?? auth.teamIds[0] ?? null,
          ownerId: lead.ownerId ?? auth.userId,
          companyId: company.id,
          primaryContactId: contact.id,
          pipelineId: pipeline.id,
          stageId: firstStage.id,
          title: oppTitle,
          amountMinor: amount,
          currency: input.currency || lead.currency,
          probability: firstStage.probability,
          expectedCloseDate: input.expectedCloseDate
            ? new Date(input.expectedCloseDate)
            : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          nextAction: 'Schedule initial discovery meeting',
        },
      });

      await tx.opportunityStageHistory.create({
        data: {
          organizationId: auth.organizationId,
          opportunityId: opportunity.id,
          fromStageId: null,
          toStageId: firstStage.id,
          changedById: auth.userId,
          reason: `Converted from Lead ${lead.id}`,
        },
      });
    }

    // 5. Mark Lead converted + reassign Lead activities/tasks to Contact/Opportunity
    const updatedLead = await tx.lead.update({
      where: { id: lead.id },
      data: {
        status: LeadStatus.CONVERTED,
        convertedAt: new Date(),
        convertedContactId: contact.id,
        convertedCompanyId: company.id,
        convertedOppId: opportunity?.id ?? null,
        version: { increment: 1 },
      },
    });

    await tx.activity.create({
      data: {
        organizationId: auth.organizationId,
        userId: auth.userId,
        leadId: lead.id,
        contactId: contact.id,
        companyId: company.id,
        opportunityId: opportunity?.id ?? null,
        type: 'SYSTEM_EVENT',
        direction: 'INTERNAL',
        subject: 'Lead Converted',
        body: `Lead ${lead.email} converted into Contact ${contact.id} and Company ${company.name}.`,
      },
    });

    await writeAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'LEAD_CONVERTED',
      entityType: 'Lead',
      entityId: lead.id,
      correlationId,
      afterState: {
        contactId: contact.id,
        companyId: company.id,
        opportunityId: opportunity?.id ?? null,
      },
    });

    return { lead: updatedLead, contact, company, opportunity };
  });
}
