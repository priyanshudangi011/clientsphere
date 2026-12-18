import crypto from 'node:crypto';
import { prisma, ConsentChannel, ConsentStatus, Prisma } from '@clientsphere/database';
import { ErrorCode } from '@clientsphere/shared';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { AuthContext } from '../middleware/auth.js';
import { writeAuditLog } from './auditService.js';

export function computeWebhookSignature(payloadString: string, timestamp: string): string {
  return crypto
    .createHmac('sha256', env.webhookSigningSecret)
    .update(`${timestamp}.${payloadString}`)
    .digest('hex');
}

export async function listIntegrations(auth: AuthContext) {
  const [integrations, webhookEvents, consentRecords] = await Promise.all([
    prisma.integration.findMany({
      where: { organizationId: auth.organizationId },
      orderBy: { category: 'asc' },
    }),
    prisma.webhookEvent.findMany({
      where: { organizationId: auth.organizationId },
      orderBy: { receivedAt: 'desc' },
      take: 25,
    }),
    prisma.consentRecord.findMany({
      where: { organizationId: auth.organizationId },
      include: { contact: { select: { id: true, firstName: true, lastName: true, email: true } } },
      orderBy: { recordedAt: 'desc' },
      take: 30,
    }),
  ]);
  return { integrations, webhookEvents, consentRecords };
}

export async function updateConsentRecord(
  auth: AuthContext,
  input: {
    contactId: string;
    channel: ConsentChannel;
    status: ConsentStatus;
    source: string;
    proofReference?: string;
  }
) {
  const contact = await prisma.contact.findFirst({
    where: { id: input.contactId, organizationId: auth.organizationId, isMerged: false },
  });
  if (!contact) throw new AppError(404, ErrorCode.NOT_FOUND, 'Contact not found');

  return prisma.$transaction(async (tx) => {
    const rec = await tx.consentRecord.upsert({
      where: {
        organizationId_contactId_channel: {
          organizationId: auth.organizationId,
          contactId: contact.id,
          channel: input.channel,
        },
      },
      update: {
        status: input.status,
        source: input.source,
        proofReference: input.proofReference ?? null,
        updatedById: auth.userId,
        recordedAt: new Date(),
      },
      create: {
        organizationId: auth.organizationId,
        contactId: contact.id,
        channel: input.channel,
        status: input.status,
        source: input.source,
        proofReference: input.proofReference ?? null,
        updatedById: auth.userId,
      },
    });

    await writeAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'CONSENT_UPDATED',
      entityType: 'ConsentRecord',
      entityId: rec.id,
      afterState: { contactId: contact.id, channel: input.channel, status: input.status },
    });

    return rec;
  });
}

/**
 * Signed Webhook Verification & Replay Prevention:
 * - Verifies HMAC-SHA256 signature (`X-ClientSphere-Signature` + `X-ClientSphere-Timestamp`)
 * - Rejects stale timestamps (>5 min drift)
 * - Enforces idempotency/replay prevention via unique (organizationId, provider, externalEventId)
 */
export async function ingestSignedWebhook(params: {
  orgSlug: string;
  provider: string;
  externalEventId: string;
  timestamp: string;
  signature: string;
  rawBody: string;
  payload: Record<string, unknown>;
}) {
  const org = await prisma.organization.findUnique({ where: { slug: params.orgSlug } });
  if (!org) throw new AppError(404, ErrorCode.NOT_FOUND, 'Organization not found');

  const tsNum = Number(params.timestamp);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > 300) {
    throw new AppError(401, ErrorCode.UNAUTHORIZED, 'Webhook timestamp outside 5-minute replay window');
  }

  const expectedSig = computeWebhookSignature(params.rawBody, params.timestamp);
  const sigBuf = Buffer.from(params.signature, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  const signatureValid = sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);

  if (!signatureValid) {
    throw new AppError(401, ErrorCode.UNAUTHORIZED, 'Invalid webhook HMAC signature');
  }

  // Replay protection via unique constraint
  const existing = await prisma.webhookEvent.findUnique({
    where: {
      organizationId_provider_externalEventId: {
        organizationId: org.id,
        provider: params.provider,
        externalEventId: params.externalEventId,
      },
    },
  });
  if (existing) {
    throw new AppError(409, ErrorCode.CONFLICT, 'Duplicate webhook event ID rejected (replay prevented)');
  }

  const recorded = await prisma.webhookEvent.create({
    data: {
      organizationId: org.id,
      provider: params.provider,
      externalEventId: params.externalEventId,
      signatureValid: true,
      payload: params.payload as Prisma.InputJsonValue,
      status: 'PROCESSED',
      processedAt: new Date(),
    },
  });

  return recorded;
}

export async function runSandboxIntegrationTest(
  auth: AuthContext,
  provider: string,
  payload: { recipientEmail?: string; subject?: string; contactId?: string }
) {
  const integ = await prisma.integration.findUnique({
    where: { organizationId_provider: { organizationId: auth.organizationId, provider } },
  });
  if (!integ) throw new AppError(404, ErrorCode.NOT_FOUND, 'Integration not configured');
  if (!integ.isEnabled) throw new AppError(400, ErrorCode.VALIDATION_ERROR, 'Integration is disabled');

  // Check consent if contactId is specified for email/telephony
  if (payload.contactId && (integ.category === 'EMAIL' || integ.category === 'TELEPHONY')) {
    const channel = integ.category === 'EMAIL' ? ConsentChannel.EMAIL : ConsentChannel.PHONE;
    const consent = await prisma.consentRecord.findUnique({
      where: {
        organizationId_contactId_channel: {
          organizationId: auth.organizationId,
          contactId: payload.contactId,
          channel,
        },
      },
    });
    if (consent?.status === ConsentStatus.REVOKED) {
      throw new AppError(403, ErrorCode.FORBIDDEN, `Contact has revoked ${channel} consent`);
    }
  }

  const activity = await prisma.activity.create({
    data: {
      organizationId: auth.organizationId,
      userId: auth.userId,
      contactId: payload.contactId ?? null,
      type: integ.category === 'TELEPHONY' ? 'CALL' : integ.category === 'CALENDAR' ? 'MEETING' : 'EMAIL',
      direction: 'OUTBOUND',
      subject: `[SANDBOX ${integ.category}] ${payload.subject || 'Integration Event Verification'}`,
      body: `Executed via ${integ.displayName} (Sandbox mode — no external customer message transmitted).`,
      metadata: { sandbox: true, provider, recipientEmail: payload.recipientEmail || 'sandbox@example.invalid' },
    },
  });

  await prisma.integration.update({
    where: { id: integ.id },
    data: { lastSyncAt: new Date(), lastStatus: 'HEALTHY' },
  });

  return { sandbox: true, provider, activityId: activity.id };
}
