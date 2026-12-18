import { prisma, DuplicateStatus } from '@clientsphere/database';
import {
  ErrorCode,
  RESTRICTED_COMPANY_FIELDS_BY_ROLE,
  RESTRICTED_CONTACT_FIELDS_BY_ROLE,
  UserRole,
  redactRestrictedFields,
} from '@clientsphere/shared';
import { AppError } from '../lib/errors.js';
import { AuthContext } from '../middleware/auth.js';
import { normalizeCompanyName, normalizeEmail, normalizePhone } from './leadService.js';
import { writeAuditLog } from './auditService.js';

function sanitizeContactForRole<T extends Record<string, unknown>>(contact: T, role: UserRole): T {
  return redactRestrictedFields(contact, RESTRICTED_CONTACT_FIELDS_BY_ROLE[role]);
}

function sanitizeCompanyForRole<T extends Record<string, unknown>>(company: T, role: UserRole): T {
  return redactRestrictedFields(company, RESTRICTED_COMPANY_FIELDS_BY_ROLE[role]);
}

export async function listContacts(
  auth: AuthContext,
  query: { page: number; pageSize: number; search?: string }
) {
  const where: Record<string, unknown> = {
    organizationId: auth.organizationId,
    isMerged: false,
  };

  if (query.search) {
    where.OR = [
      { firstName: { contains: query.search, mode: 'insensitive' } },
      { lastName: { contains: query.search, mode: 'insensitive' } },
      { email: { contains: query.search, mode: 'insensitive' } },
      { jobTitle: { contains: query.search, mode: 'insensitive' } },
    ];
  }

  const [rawItems, total] = await Promise.all([
    prisma.contact.findMany({
      where,
      include: {
        owner: { select: { id: true, firstName: true, lastName: true } },
        companies: {
          include: { company: { select: { id: true, name: true, industry: true } } },
        },
        consents: { select: { channel: true, status: true } },
      },
      orderBy: { updatedAt: 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.contact.count({ where }),
  ]);

  const items = rawItems.map((c) => sanitizeContactForRole(c as unknown as Record<string, unknown>, auth.role));
  return {
    items,
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}

export async function getContactDetail(auth: AuthContext, contactId: string) {
  const contact = await prisma.contact.findFirst({
    where: { id: contactId, organizationId: auth.organizationId, isMerged: false },
    include: {
      owner: { select: { id: true, firstName: true, lastName: true, email: true } },
      companies: {
        include: {
          company: { select: { id: true, name: true, industry: true, domain: true } },
        },
      },
      opportunities: {
        include: {
          stage: { select: { id: true, name: true, slug: true, colorHex: true } },
          company: { select: { id: true, name: true } },
        },
      },
      activities: { orderBy: { occurredAt: 'desc' }, take: 25 },
      tasks: { orderBy: { dueAt: 'asc' }, take: 20 },
      notes: {
        include: { author: { select: { id: true, firstName: true, lastName: true } } },
        orderBy: { createdAt: 'desc' },
        take: 20,
      },
      consents: true,
    },
  });

  if (!contact) throw new AppError(404, ErrorCode.NOT_FOUND, 'Contact not found');
  return sanitizeContactForRole(contact as unknown as Record<string, unknown>, auth.role);
}

export async function createContact(
  auth: AuthContext,
  input: {
    firstName: string;
    lastName: string;
    email: string;
    phone?: string | null;
    jobTitle?: string | null;
    department?: string | null;
    companyIds?: string[];
    primaryCompanyId?: string | null;
    roleAtCompany?: string | null;
  },
  correlationId?: string
) {
  const normalizedEmail = normalizeEmail(input.email);

  // Duplicate prevention on active contact email within the same organization
  const existing = await prisma.contact.findFirst({
    where: { organizationId: auth.organizationId, normalizedEmail, isMerged: false },
  });
  if (existing) {
    throw new AppError(409, ErrorCode.DUPLICATE_RECORD, `Contact with email ${normalizedEmail} already exists`, {
      existingContactId: existing.id,
    });
  }

  const companyIds = Array.from(
    new Set([...(input.companyIds ?? []), ...(input.primaryCompanyId ? [input.primaryCompanyId] : [])])
  );

  // Verify all linked companies belong to the same tenant
  if (companyIds.length > 0) {
    const validCompanies = await prisma.company.count({
      where: { id: { in: companyIds }, organizationId: auth.organizationId, isMerged: false },
    });
    if (validCompanies !== companyIds.length) {
      throw new AppError(400, ErrorCode.VALIDATION_ERROR, 'One or more company IDs do not belong to your organization');
    }
  }

  const contact = await prisma.$transaction(async (tx) => {
    const created = await tx.contact.create({
      data: {
        organizationId: auth.organizationId,
        ownerId: auth.userId,
        firstName: input.firstName,
        lastName: input.lastName,
        email: input.email.trim(),
        normalizedEmail,
        phone: input.phone ?? null,
        normalizedPhone: normalizePhone(input.phone),
        jobTitle: input.jobTitle ?? null,
        department: input.department ?? null,
      },
    });

    for (const companyId of companyIds) {
      await tx.contactCompany.create({
        data: {
          organizationId: auth.organizationId,
          contactId: created.id,
          companyId,
          isPrimary: companyId === (input.primaryCompanyId ?? companyIds[0]),
          roleTitle: input.roleAtCompany ?? input.jobTitle ?? null,
        },
      });
    }

    await writeAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'CONTACT_CREATED',
      entityType: 'Contact',
      entityId: created.id,
      correlationId,
      afterState: { email: created.email, companyIds },
    });

    return created;
  });

  return getContactDetail(auth, contact.id);
}

/**
 * Links a Contact to an additional Company (preserving many-to-many relationships).
 */
export async function linkContactToCompany(
  auth: AuthContext,
  contactId: string,
  companyId: string,
  roleTitle?: string,
  isPrimary = false
) {
  const [contact, company] = await Promise.all([
    prisma.contact.findFirst({ where: { id: contactId, organizationId: auth.organizationId, isMerged: false } }),
    prisma.company.findFirst({ where: { id: companyId, organizationId: auth.organizationId, isMerged: false } }),
  ]);

  if (!contact) throw new AppError(404, ErrorCode.NOT_FOUND, 'Contact not found');
  if (!company) throw new AppError(404, ErrorCode.NOT_FOUND, 'Company not found');

  return prisma.$transaction(async (tx) => {
    if (isPrimary) {
      await tx.contactCompany.updateMany({
        where: { contactId, organizationId: auth.organizationId },
        data: { isPrimary: false },
      });
    }
    const link = await tx.contactCompany.upsert({
      where: { contactId_companyId: { contactId, companyId } },
      update: { roleTitle: roleTitle ?? undefined, isPrimary },
      create: {
        organizationId: auth.organizationId,
        contactId,
        companyId,
        roleTitle: roleTitle ?? contact.jobTitle ?? null,
        isPrimary,
      },
      include: { company: { select: { id: true, name: true, industry: true } } },
    });

    await writeAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'CONTACT_COMPANY_LINKED',
      entityType: 'Contact',
      entityId: contactId,
      afterState: { companyId, roleTitle, isPrimary },
    });

    return link;
  });
}

export async function listCompanies(
  auth: AuthContext,
  query: { page: number; pageSize: number; search?: string }
) {
  const where: Record<string, unknown> = {
    organizationId: auth.organizationId,
    isMerged: false,
  };
  if (query.search) {
    where.OR = [
      { name: { contains: query.search, mode: 'insensitive' } },
      { industry: { contains: query.search, mode: 'insensitive' } },
      { domain: { contains: query.search, mode: 'insensitive' } },
    ];
  }

  const [rawItems, total] = await Promise.all([
    prisma.company.findMany({
      where,
      include: {
        owner: { select: { id: true, firstName: true, lastName: true } },
        _count: { select: { contacts: true, opportunities: true } },
      },
      orderBy: { updatedAt: 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.company.count({ where }),
  ]);

  const items = rawItems.map((c) => sanitizeCompanyForRole(c as unknown as Record<string, unknown>, auth.role));
  return {
    items,
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}

export async function getCompanyDetail(auth: AuthContext, companyId: string) {
  const company = await prisma.company.findFirst({
    where: { id: companyId, organizationId: auth.organizationId, isMerged: false },
    include: {
      owner: { select: { id: true, firstName: true, lastName: true, email: true } },
      contacts: {
        include: {
          contact: { select: { id: true, firstName: true, lastName: true, email: true, jobTitle: true } },
        },
      },
      opportunities: {
        include: { stage: { select: { id: true, name: true, colorHex: true } } },
        orderBy: { updatedAt: 'desc' },
      },
      activities: { orderBy: { occurredAt: 'desc' }, take: 20 },
      notes: { orderBy: { createdAt: 'desc' }, take: 20 },
    },
  });
  if (!company) throw new AppError(404, ErrorCode.NOT_FOUND, 'Company not found');
  return sanitizeCompanyForRole(company as unknown as Record<string, unknown>, auth.role);
}

export async function createCompany(
  auth: AuthContext,
  input: {
    name: string;
    domain?: string | null;
    industry?: string | null;
    employeeCount?: number | null;
    annualRevenueMinor?: number | null;
    currency: string;
    country?: string | null;
    website?: string | null;
  },
  correlationId?: string
) {
  const normalizedName = normalizeCompanyName(input.name) || input.name.toLowerCase();
  const created = await prisma.$transaction(async (tx) => {
    const comp = await tx.company.create({
      data: {
        organizationId: auth.organizationId,
        ownerId: auth.userId,
        name: input.name.trim(),
        normalizedName,
        domain: input.domain ?? null,
        industry: input.industry ?? null,
        employeeCount: input.employeeCount ?? null,
        annualRevenueMinor: BigInt(input.annualRevenueMinor ?? 0),
        currency: input.currency,
        country: input.country ?? null,
        website: input.website ?? null,
      },
    });
    await writeAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'COMPANY_CREATED',
      entityType: 'Company',
      entityId: comp.id,
      correlationId,
      afterState: { name: comp.name },
    });
    return comp;
  });
  return sanitizeCompanyForRole(created as unknown as Record<string, unknown>, auth.role);
}

export async function listDuplicateCandidates(auth: AuthContext) {
  return prisma.duplicateCandidate.findMany({
    where: { organizationId: auth.organizationId },
    orderBy: [{ status: 'asc' }, { confidenceScore: 'desc' }],
  });
}

/**
 * Transactional Duplicate Contact Merge:
 * Merges secondaryContactId into primaryContactId while preserving all company associations,
 * opportunity relationships, activities, tasks, notes, consent records, and recording MergeHistory + AuditLog.
 */
export async function mergeDuplicateContacts(
  auth: AuthContext,
  params: {
    primaryContactId: string;
    secondaryContactId: string;
    candidateId?: string;
  },
  correlationId?: string
) {
  if (params.primaryContactId === params.secondaryContactId) {
    throw new AppError(400, ErrorCode.VALIDATION_ERROR, 'Primary and secondary contact cannot be identical');
  }

  return prisma.$transaction(async (tx) => {
    const [primary, secondary] = await Promise.all([
      tx.contact.findFirst({
        where: { id: params.primaryContactId, organizationId: auth.organizationId, isMerged: false },
        include: { companies: true },
      }),
      tx.contact.findFirst({
        where: { id: params.secondaryContactId, organizationId: auth.organizationId, isMerged: false },
        include: { companies: true },
      }),
    ]);

    if (!primary || !secondary) {
      throw new AppError(404, ErrorCode.NOT_FOUND, 'One or both contacts not found or already merged');
    }

    // 1. Preserve all ContactCompany associations onto primary
    let reassignedCompanies = 0;
    const primaryCompanyIds = new Set(primary.companies.map((c) => c.companyId));
    for (const link of secondary.companies) {
      if (!primaryCompanyIds.has(link.companyId)) {
        await tx.contactCompany.create({
          data: {
            organizationId: auth.organizationId,
            contactId: primary.id,
            companyId: link.companyId,
            isPrimary: false,
            roleTitle: link.roleTitle,
            department: link.department,
          },
        });
        reassignedCompanies += 1;
      }
      await tx.contactCompany.delete({ where: { id: link.id } });
    }

    // 2. Reassign Opportunities, Activities, Tasks, Notes
    const [oppRes, actRes, taskRes, noteRes] = await Promise.all([
      tx.opportunity.updateMany({
        where: { organizationId: auth.organizationId, primaryContactId: secondary.id },
        data: { primaryContactId: primary.id },
      }),
      tx.activity.updateMany({
        where: { organizationId: auth.organizationId, contactId: secondary.id },
        data: { contactId: primary.id },
      }),
      tx.task.updateMany({
        where: { organizationId: auth.organizationId, contactId: secondary.id },
        data: { contactId: primary.id },
      }),
      tx.note.updateMany({
        where: { organizationId: auth.organizationId, contactId: secondary.id },
        data: { contactId: primary.id },
      }),
    ]);

    // 3. Mark secondary merged and fill missing fields on primary
    await tx.contact.update({
      where: { id: secondary.id },
      data: { isMerged: true, mergedIntoId: primary.id, version: { increment: 1 } },
    });

    await tx.contact.update({
      where: { id: primary.id },
      data: {
        phone: primary.phone || secondary.phone,
        jobTitle: primary.jobTitle || secondary.jobTitle,
        version: { increment: 1 },
      },
    });

    if (params.candidateId) {
      await tx.duplicateCandidate.updateMany({
        where: { id: params.candidateId, organizationId: auth.organizationId },
        data: { status: DuplicateStatus.MERGED, resolvedById: auth.userId, resolvedAt: new Date() },
      });
    }

    const counts = {
      companyAssociations: reassignedCompanies,
      opportunities: oppRes.count,
      activities: actRes.count,
      tasks: taskRes.count,
      notes: noteRes.count,
    };

    const mergeRecord = await tx.mergeHistory.create({
      data: {
        organizationId: auth.organizationId,
        entityType: 'CONTACT',
        survivingId: primary.id,
        mergedId: secondary.id,
        mergedById: auth.userId,
        snapshotBefore: {
          secondaryEmail: secondary.email,
          secondaryName: `${secondary.firstName} ${secondary.lastName}`,
          secondaryCompanies: secondary.companies.map((c) => c.companyId),
        },
        reassignedCounts: counts,
      },
    });

    await writeAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'CONTACT_MERGED',
      entityType: 'Contact',
      entityId: primary.id,
      correlationId,
      beforeState: { secondaryId: secondary.id },
      afterState: counts,
    });

    return { mergeRecord, survivingContactId: primary.id, reassignedCounts: counts };
  });
}
