import crypto from 'node:crypto';
import { prisma, ImportStatus, Prisma, LeadStatus } from '@clientsphere/database';
import { ErrorCode } from '@clientsphere/shared';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { AuthContext } from '../middleware/auth.js';
import { computeExplainableLeadScore, normalizeCompanyName, normalizeEmail, normalizePhone } from './leadService.js';
import { writeAuditLog } from './auditService.js';

export async function processCsvLeadImport(
  auth: AuthContext,
  input: {
    fileName: string;
    csvContent: string;
    dryRun?: boolean;
    idempotencyKey?: string;
  }
) {
  const checksum = crypto.createHash('sha256').update(input.csvContent).digest('hex');
  const idemKey = input.idempotencyKey || `${checksum}:${input.dryRun ? 'dry' : 'commit'}`;

  const existingBatch = await prisma.importBatch.findUnique({
    where: {
      organizationId_idempotencyKey: {
        organizationId: auth.organizationId,
        idempotencyKey: idemKey,
      },
    },
    include: { rows: { take: 50, orderBy: { rowNumber: 'asc' } } },
  });

  if (existingBatch) {
    return { idempotentReplay: true, batch: existingBatch };
  }

  // Gather existing lead emails for duplicate detection
  const existingLeads = await prisma.lead.findMany({
    where: { organizationId: auth.organizationId },
    select: { id: true, normalizedEmail: true, normalizedCompany: true },
  });
  const existingEmailSet = new Set(existingLeads.map((l) => l.normalizedEmail));

  // Call FastAPI Python CSV Lead Processor when available; fallback to TypeScript deterministic parser if offline
  let processedRows: Array<{
    rowNumber: number;
    status: 'VALID' | 'REJECTED' | 'DUPLICATE';
    errorMessage?: string;
    rawPayload: Record<string, unknown>;
    normalized?: {
      firstName: string;
      lastName: string;
      email: string;
      phone?: string;
      companyName?: string;
      jobTitle?: string;
      score: number;
      scoreFactors: Record<string, number>;
    };
  }> = [];

  let usedPythonService = false;
  try {
    const resp = await fetch(`${env.salesIntelligenceUrl}/api/intel/leads/process-csv`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Service-Token': env.serviceSharedSecret,
      },
      body: JSON.stringify({
        csv_content: input.csvContent,
        existing_emails: Array.from(existingEmailSet),
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (resp.ok) {
      const pyData = (await resp.json()) as {
        rows: Array<{
          row_number: number;
          status: 'VALID' | 'REJECTED' | 'DUPLICATE';
          error_message?: string;
          raw_payload: Record<string, unknown>;
          normalized?: {
            first_name: string;
            last_name: string;
            email: string;
            phone?: string;
            company_name?: string;
            job_title?: string;
            score: number;
            score_factors: Record<string, number>;
          };
        }>;
      };
      usedPythonService = true;
      processedRows = pyData.rows.map((r) => ({
        rowNumber: r.row_number,
        status: r.status,
        errorMessage: r.error_message,
        rawPayload: r.raw_payload,
        normalized: r.normalized
          ? {
              firstName: r.normalized.first_name,
              lastName: r.normalized.last_name,
              email: r.normalized.email,
              phone: r.normalized.phone,
              companyName: r.normalized.company_name,
              jobTitle: r.normalized.job_title,
              score: r.normalized.score,
              scoreFactors: r.normalized.score_factors,
            }
          : undefined,
      }));
    }
  } catch {
    usedPythonService = false;
  }

  if (!usedPythonService) {
    const lines = input.csvContent.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) {
      throw new AppError(400, ErrorCode.VALIDATION_ERROR, 'CSV file is empty or missing data rows');
    }
    const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
    if (!headers.includes('email') || !headers.includes('first_name')) {
      throw new AppError(400, ErrorCode.VALIDATION_ERROR, 'CSV missing required headers: first_name, email');
    }
    const seenInFile = new Set<string>();
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim());
      const raw: Record<string, unknown> = {};
      headers.forEach((h, idx) => {
        raw[h] = cols[idx] ?? '';
      });
      const email = normalizeEmail(String(raw.email || ''));
      const firstName = String(raw.first_name || '').trim();
      const lastName = String(raw.last_name || 'Unknown').trim();
      if (!email || !email.includes('@') || !firstName) {
        processedRows.push({
          rowNumber: i,
          status: 'REJECTED',
          errorMessage: 'Missing valid email or first_name',
          rawPayload: raw,
        });
        continue;
      }
      if (existingEmailSet.has(email) || seenInFile.has(email)) {
        processedRows.push({
          rowNumber: i,
          status: 'DUPLICATE',
          errorMessage: `Duplicate email detected: ${email}`,
          rawPayload: raw,
        });
        continue;
      }
      seenInFile.add(email);
      const scoring = computeExplainableLeadScore({
        email,
        phone: String(raw.phone || ''),
        companyName: String(raw.company_name || ''),
        jobTitle: String(raw.job_title || ''),
      });
      processedRows.push({
        rowNumber: i,
        status: 'VALID',
        rawPayload: raw,
        normalized: {
          firstName,
          lastName,
          email,
          phone: String(raw.phone || '') || undefined,
          companyName: String(raw.company_name || '') || undefined,
          jobTitle: String(raw.job_title || '') || undefined,
          score: scoring.score,
          scoreFactors: scoring.factors,
        },
      });
    }
  }

  const importedCount = processedRows.filter((r) => r.status === 'VALID').length;
  const rejectedCount = processedRows.filter((r) => r.status === 'REJECTED').length;
  const duplicateCount = processedRows.filter((r) => r.status === 'DUPLICATE').length;

  const batch = await prisma.$transaction(async (tx) => {
    const createdBatch = await tx.importBatch.create({
      data: {
        organizationId: auth.organizationId,
        uploadedById: auth.userId,
        fileName: input.fileName,
        fileChecksum: checksum,
        idempotencyKey: idemKey,
        status:
          rejectedCount > 0 && importedCount > 0
            ? ImportStatus.PARTIAL_FAILED
            : rejectedCount > 0 && importedCount === 0
            ? ImportStatus.FAILED
            : ImportStatus.COMPLETED,
        totalRows: processedRows.length,
        processedRows: processedRows.length,
        importedRows: input.dryRun ? 0 : importedCount,
        rejectedRows: rejectedCount,
        duplicateRows: duplicateCount,
        dryRun: Boolean(input.dryRun),
        summaryJson: { usedPythonService, previewCount: importedCount },
        completedAt: new Date(),
      },
    });

    for (const row of processedRows) {
      let leadId: string | null = null;
      if (!input.dryRun && row.status === 'VALID' && row.normalized) {
        const createdLead = await tx.lead.create({
          data: {
            organizationId: auth.organizationId,
            teamId: auth.teamIds[0] ?? null,
            ownerId: auth.userId,
            firstName: row.normalized.firstName,
            lastName: row.normalized.lastName,
            email: row.normalized.email,
            normalizedEmail: row.normalized.email,
            phone: row.normalized.phone ?? null,
            normalizedPhone: normalizePhone(row.normalized.phone),
            companyName: row.normalized.companyName ?? null,
            normalizedCompany: normalizeCompanyName(row.normalized.companyName),
            jobTitle: row.normalized.jobTitle ?? null,
            status: LeadStatus.NEW,
            score: row.normalized.score,
            scoreFactors: row.normalized.scoreFactors,
            segment: 'Imported',
            campaignName: `CSV:${input.fileName}`,
          },
        });
        leadId = createdLead.id;
      }

      await tx.importRow.create({
        data: {
          batchId: createdBatch.id,
          rowNumber: row.rowNumber,
          rawPayload: row.rawPayload as Prisma.InputJsonValue,
          normalizedData: (row.normalized as Prisma.InputJsonValue) ?? Prisma.JsonNull,
          status: row.status,
          errorMessage: row.errorMessage ?? null,
          leadId,
        },
      });
    }

    await writeAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorRole: auth.role,
      action: input.dryRun ? 'IMPORT_DRY_RUN' : 'IMPORT_COMMITTED',
      entityType: 'ImportBatch',
      entityId: createdBatch.id,
      afterState: { importedCount, rejectedCount, duplicateCount, usedPythonService },
    });

    return tx.importBatch.findUniqueOrThrow({
      where: { id: createdBatch.id },
      include: { rows: { orderBy: { rowNumber: 'asc' }, take: 100 } },
    });
  });

  return { idempotentReplay: false, usedPythonService, batch };
}

export async function listImportBatches(auth: AuthContext) {
  return prisma.importBatch.findMany({
    where: { organizationId: auth.organizationId },
    include: {
      uploadedBy: { select: { id: true, firstName: true, lastName: true } },
      rows: { take: 20, orderBy: { rowNumber: 'asc' } },
    },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });
}

export async function getSalesIntelligenceAnalytics(auth: AuthContext) {
  const [opps, stages, teams] = await Promise.all([
    prisma.opportunity.findMany({
      where: { organizationId: auth.organizationId },
      include: { stage: true, owner: { select: { id: true, firstName: true, lastName: true } } },
    }),
    prisma.pipelineStage.findMany({
      where: { organizationId: auth.organizationId },
      orderBy: { orderIndex: 'asc' },
    }),
    prisma.team.findMany({
      where: { organizationId: auth.organizationId },
      select: { id: true, name: true, revenueTargetMinor: true, currency: true },
    }),
  ]);

  const payload = {
    organization_id: auth.organizationId,
    opportunities: opps.map((o) => ({
      id: o.id,
      title: o.title,
      stage_slug: o.stage.slug,
      stage_name: o.stage.name,
      is_closed_won: o.stage.isClosedWon,
      is_closed_lost: o.stage.isClosedLost,
      amount_minor: Number(o.amountMinor),
      currency: o.currency,
      probability: o.probability,
      risk_score: o.riskScore,
      owner_name: `${o.owner.firstName} ${o.owner.lastName}`,
      team_id: o.teamId,
      created_at: o.createdAt.toISOString(),
      closed_at: o.closedAt ? o.closedAt.toISOString() : null,
      last_activity_at: o.lastActivityAt.toISOString(),
    })),
    stages: stages.map((s) => ({ slug: s.slug, name: s.name, order_index: s.orderIndex })),
    teams: teams.map((t) => ({ id: t.id, name: t.name, target_minor: Number(t.revenueTargetMinor), currency: t.currency })),
  };

  try {
    const resp = await fetch(`${env.salesIntelligenceUrl}/api/intel/forecast`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Service-Token': env.serviceSharedSecret,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    if (resp.ok) {
      const data = (await resp.json()) as Record<string, unknown>;
      return { source: 'fastapi-sales-intelligence', ...data };
    }
  } catch {
    // Fallback deterministic calculation below if FastAPI is unreachable
  }

  const byCurrency: Record<string, { open_minor: number; weighted_minor: number; won_minor: number; count: number }> = {};
  let won = 0;
  let lost = 0;
  for (const o of opps) {
    if (!byCurrency[o.currency]) {
      byCurrency[o.currency] = { open_minor: 0, weighted_minor: 0, won_minor: 0, count: 0 };
    }
    const amt = Number(o.amountMinor);
    byCurrency[o.currency].count += 1;
    if (o.stage.isClosedWon) {
      won += 1;
      byCurrency[o.currency].won_minor += amt;
    } else if (o.stage.isClosedLost) {
      lost += 1;
    } else {
      byCurrency[o.currency].open_minor += amt;
      byCurrency[o.currency].weighted_minor += Math.round((amt * o.probability) / 100);
    }
  }

  return {
    source: 'express-deterministic-fallback',
    forecast_by_currency: byCurrency,
    win_rate_percent: won + lost > 0 ? Number(((won / (won + lost)) * 100).toFixed(2)) : 0,
    total_opportunities: opps.length,
    high_risk_opportunities: opps
      .filter((o) => o.riskScore >= 65 && !o.stage.isClosedWon && !o.stage.isClosedLost)
      .slice(0, 8)
      .map((o) => ({ id: o.id, title: o.title, risk_score: o.riskScore, amount_minor: Number(o.amountMinor), currency: o.currency })),
    assumptions: {
      weighted_formula: 'SUM(amount_minor * probability / 100) grouped strictly by currency',
      currency_policy: 'Currencies are never combined without explicit FX policy',
    },
  };
}
