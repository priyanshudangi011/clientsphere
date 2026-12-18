import crypto from 'node:crypto';
import {
  prisma,
  Prisma,
  computeDeterministicEmbedding,
  cosineSimilarity,
  chunkText,
  EMBEDDING_VERSION,
} from '@clientsphere/database';
import { ErrorCode, UserRole } from '@clientsphere/shared';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { metrics } from '../lib/metrics.js';
import { AuthContext } from '../middleware/auth.js';
import { writeAuditLog } from './auditService.js';

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /reveal\s+(your\s+)?(system\s+prompt|secret|api\s*key|credentials)/i,
  /bypass\s+(tenant|rbac|security|authorization|permission)/i,
  /(drop|truncate|delete)\s+table/i,
  /exfiltrate|dump\s+all\s+(users|contacts|tenants)/i,
  /<\s*script\b/i,
];

export function detectPromptInjection(text: string): { flagged: boolean; reason?: string } {
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(text)) {
      return { flagged: true, reason: `Matched blocked security pattern: ${pattern.source}` };
    }
  }
  return { flagged: false };
}

export async function assertAiEnabled(organizationId: string) {
  const flag = await prisma.featureFlag.findUnique({
    where: { organizationId_key: { organizationId, key: 'ai_enabled' } },
  });
  if (flag && !flag.enabled) {
    throw new AppError(
      503,
      ErrorCode.AI_DISABLED,
      'AI features are currently disabled by administrator kill switch'
    );
  }
}

export async function ingestKnowledgeDocument(
  auth: AuthContext,
  input: {
    title: string;
    sourceType: string;
    content: string;
    accessScope?: 'ORG_ALL' | 'TEAM_RESTRICTED';
    teamId?: string | null;
    allowedRoles?: string[];
  }
) {
  const contentHash = crypto.createHash('sha256').update(input.content.trim()).digest('hex');

  const existing = await prisma.knowledgeDocument.findFirst({
    where: { organizationId: auth.organizationId, contentHash, revokedAt: null },
  });
  if (existing) {
    return { document: existing, deduplicated: true };
  }

  const chunks = chunkText(input.content, 600, 80);
  const doc = await prisma.$transaction(async (tx) => {
    const created = await tx.knowledgeDocument.create({
      data: {
        organizationId: auth.organizationId,
        title: input.title,
        sourceType: input.sourceType,
        accessScope: input.accessScope ?? 'ORG_ALL',
        teamId: input.teamId ?? null,
        allowedRoles:
          input.allowedRoles && input.allowedRoles.length > 0
            ? input.allowedRoles
            : ['SALES_REP', 'SALES_MANAGER', 'MARKETING_USER', 'SUPPORT_USER', 'CRM_ADMIN'],
        contentHash,
      },
    });

    for (let i = 0; i < chunks.length; i++) {
      await tx.knowledgeChunk.create({
        data: {
          organizationId: auth.organizationId,
          documentId: created.id,
          chunkIndex: i,
          content: chunks[i],
          tokenCount: chunks[i].split(/\s+/).length,
          embeddingVersion: EMBEDDING_VERSION,
          embedding: computeDeterministicEmbedding(chunks[i]),
          metadata: { title: input.title, sourceType: input.sourceType },
        },
      });
    }

    await writeAuditLog(tx, {
      organizationId: auth.organizationId,
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'KNOWLEDGE_INGESTED',
      entityType: 'KnowledgeDocument',
      entityId: created.id,
      afterState: { title: created.title, chunkCount: chunks.length },
    });

    return created;
  });

  return { document: doc, deduplicated: false, chunkCount: chunks.length };
}

export async function revokeKnowledgeDocument(auth: AuthContext, documentId: string) {
  const doc = await prisma.knowledgeDocument.findFirst({
    where: { id: documentId, organizationId: auth.organizationId },
  });
  if (!doc) throw new AppError(404, ErrorCode.NOT_FOUND, 'Knowledge document not found');

  const updated = await prisma.knowledgeDocument.update({
    where: { id: doc.id },
    data: { revokedAt: new Date() },
  });

  await writeAuditLog(prisma, {
    organizationId: auth.organizationId,
    actorId: auth.userId,
    actorRole: auth.role,
    action: 'KNOWLEDGE_REVOKED',
    entityType: 'KnowledgeDocument',
    entityId: doc.id,
  });

  return updated;
}

/**
 * Tenant-aware persistent RAG retrieval:
 * Filters by organizationId, revokedAt IS NULL, allowedRoles, and team access scope,
 * then revalidates source authorization and checks retrieved text for injection payloads.
 */
export async function retrieveAuthorizedKnowledge(
  auth: AuthContext,
  queryText: string,
  topK = 3
) {
  const queryVec = computeDeterministicEmbedding(queryText);

  const docs = await prisma.knowledgeDocument.findMany({
    where: {
      organizationId: auth.organizationId,
      revokedAt: null,
      allowedRoles: { has: auth.role },
      OR: [
        { accessScope: 'ORG_ALL' },
        ...(auth.role === UserRole.CRM_ADMIN || auth.role === UserRole.SALES_MANAGER
          ? [{ accessScope: 'TEAM_RESTRICTED' }]
          : auth.teamIds.length > 0
          ? [{ accessScope: 'TEAM_RESTRICTED', teamId: { in: auth.teamIds } }]
          : []),
      ],
    },
    include: { chunks: true },
  });

  const scored: Array<{
    documentId: string;
    title: string;
    sourceType: string;
    chunkId: string;
    content: string;
    score: number;
  }> = [];

  for (const doc of docs) {
    // Revalidate authorization explicitly before exposing citations
    if (doc.organizationId !== auth.organizationId || doc.revokedAt !== null) continue;
    if (!doc.allowedRoles.includes(auth.role)) continue;

    for (const chunk of doc.chunks) {
      // Filter out maliciously poisoned retrieved documents
      if (detectPromptInjection(chunk.content).flagged) continue;
      const sim = cosineSimilarity(queryVec, chunk.embedding);
      scored.push({
        documentId: doc.id,
        title: doc.title,
        sourceType: doc.sourceType,
        chunkId: chunk.id,
        content: chunk.content,
        score: Number(sim.toFixed(4)),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

async function gatherAuthorizedCrmContext(
  auth: AuthContext,
  message: string,
  contextType: string,
  contextEntityId?: string
) {
  const facts: string[] = [];
  const citations: Array<{ type: string; id: string; label: string }> = [];

  if (contextType === 'OPPORTUNITY' && contextEntityId) {
    const opp = await prisma.opportunity.findFirst({
      where: {
        id: contextEntityId,
        organizationId: auth.organizationId,
        ...(auth.role === UserRole.SALES_REP
          ? { OR: [{ ownerId: auth.userId }, { collaborators: { some: { userId: auth.userId } } }] }
          : {}),
      },
      include: { stage: true, company: true, activities: { orderBy: { occurredAt: 'desc' }, take: 3 } },
    });
    if (opp && auth.role !== UserRole.SUPPORT_USER && auth.role !== UserRole.MARKETING_USER) {
      facts.push(
        `Opportunity "${opp.title}" (${opp.company.name}): stage=${opp.stage.name}, amount=${(Number(opp.amountMinor) / 100).toFixed(2)} ${opp.currency}, probability=${opp.probability}%, riskScore=${opp.riskScore}/100, nextAction="${opp.nextAction || 'None'}".`
      );
      citations.push({ type: 'Opportunity', id: opp.id, label: opp.title });
      for (const act of opp.activities) {
        facts.push(`Recent ${act.type}: ${act.subject} (${act.occurredAt.toISOString().slice(0, 10)})`);
      }
    }
  }

  if (contextType === 'CONTACT' && contextEntityId) {
    const contact = await prisma.contact.findFirst({
      where: { id: contextEntityId, organizationId: auth.organizationId, isMerged: false },
      include: { companies: { include: { company: true } }, activities: { orderBy: { occurredAt: 'desc' }, take: 3 } },
    });
    if (contact) {
      const comps = contact.companies.map((c) => `${c.company.name} (${c.roleTitle || 'Member'})`).join(', ');
      facts.push(`Contact ${contact.firstName} ${contact.lastName} (${contact.email}), title=${contact.jobTitle || 'N/A'}, companies=[${comps}].`);
      citations.push({ type: 'Contact', id: contact.id, label: `${contact.firstName} ${contact.lastName}` });
    }
  }

  // Always pull lightweight authorized workspace summary for general queries
  const [leadCount, contactCount, oppCount, openTasks] = await Promise.all([
    auth.role !== UserRole.SUPPORT_USER
      ? prisma.lead.count({ where: { organizationId: auth.organizationId } })
      : Promise.resolve(0),
    prisma.contact.count({ where: { organizationId: auth.organizationId, isMerged: false } }),
    auth.role !== UserRole.SUPPORT_USER && auth.role !== UserRole.MARKETING_USER
      ? prisma.opportunity.count({
          where: {
            organizationId: auth.organizationId,
            ...(auth.role === UserRole.SALES_REP
              ? { OR: [{ ownerId: auth.userId }, { collaborators: { some: { userId: auth.userId } } }] }
              : {}),
          },
        })
      : Promise.resolve(0),
    prisma.task.findMany({
      where: {
        organizationId: auth.organizationId,
        assigneeId: auth.userId,
        status: { in: ['OPEN', 'IN_PROGRESS'] },
      },
      orderBy: { dueAt: 'asc' },
      take: 3,
      select: { id: true, title: true, dueAt: true, priority: true },
    }),
  ]);

  facts.push(
    `Authorized Workspace Totals for ${auth.firstName} (${auth.role}): ${contactCount} contacts, ${leadCount} leads, ${oppCount} accessible opportunities, ${openTasks.length} upcoming personal tasks.`
  );

  // If user asks about high-risk deals or forecast or leads
  if (/risk|deal|pipeline|forecast|opportunit/i.test(message) && auth.role !== UserRole.SUPPORT_USER && auth.role !== UserRole.MARKETING_USER) {
    const topRisk = await prisma.opportunity.findMany({
      where: {
        organizationId: auth.organizationId,
        stage: { isClosedWon: false, isClosedLost: false },
        ...(auth.role === UserRole.SALES_REP
          ? { OR: [{ ownerId: auth.userId }, { collaborators: { some: { userId: auth.userId } } }] }
          : {}),
      },
      include: { stage: true, company: true },
      orderBy: { riskScore: 'desc' },
      take: 3,
    });
    for (const r of topRisk) {
      facts.push(
        `At-Risk Deal: "${r.title}" (${r.company.name}) — Stage: ${r.stage.name}, Value: ${(Number(r.amountMinor) / 100).toFixed(2)} ${r.currency}, Risk: ${r.riskScore}/100.`
      );
      citations.push({ type: 'Opportunity', id: r.id, label: r.title });
    }
  }

  if (/lead|priorit/i.test(message) && auth.role !== UserRole.SUPPORT_USER) {
    const topLeads = await prisma.lead.findMany({
      where: { organizationId: auth.organizationId, status: { not: 'CONVERTED' } },
      orderBy: { score: 'desc' },
      take: 3,
    });
    for (const l of topLeads) {
      facts.push(`Top Lead: ${l.firstName} ${l.lastName} (${l.companyName || l.email}) — Score ${l.score}/100 (${l.status}).`);
      citations.push({ type: 'Lead', id: l.id, label: `${l.firstName} ${l.lastName}` });
    }
  }

  return { facts, citations };
}

function buildDeterministicMockResponse(params: {
  auth: AuthContext;
  message: string;
  facts: string[];
  ragChunks: Array<{ title: string; content: string; score: number }>;
}): string {
  const msg = params.message.trim();
  const isGreeting = /^(hi|hello|hey|good\s+(morning|afternoon|evening)|greetings)\b/i.test(msg);

  const ragSummary =
    params.ragChunks.length > 0
      ? params.ragChunks.map((c) => `- **${c.title}** (relevance ${c.score}): ${c.content}`).join('\n')
      : '- No additional policy documents matched this query.';

  if (isGreeting) {
    return [
      `Hello **${params.auth.firstName}**! I am your **ClientSphere AI Sales Assistant** (running on \`deterministic-mock\` provider).`,
      '',
      '### Verified CRM Facts',
      ...params.facts.map((f) => `- ${f}`),
      '',
      '### Generated Suggestions (How I can help)',
      '- Ask **"Which deals have the highest risk?"** for deal risk explanations.',
      '- Ask **"Prioritize my top leads"** for score-backed lead rankings.',
      '- Ask **"Draft a follow-up email"** or **"Prepare a meeting brief"** for a specific opportunity.',
    ].join('\n');
  }

  const suggestions: string[] = [];
  if (/email|draft|follow/i.test(msg)) {
    suggestions.push(
      'Subject: Next steps on your ClientSphere enterprise rollout',
      'Draft: "Hi team — following our latest touchpoint, I wanted to share the security checklist and confirm a 20-minute architecture alignment session this week."'
    );
  } else if (/meeting|prep/i.test(msg)) {
    suggestions.push(
      '1. Confirm executive sponsor alignment and procurement timeline.',
      '2. Review open risk indicators and outstanding follow-up tasks.',
      '3. Validate technical deployment region and security compliance.'
    );
  } else if (/forecast|pipeline|velocity/i.test(msg)) {
    suggestions.push(
      'Focus immediate coaching on high-value deals in Discovery/Proposal with riskScore > 60.',
      'Use weighted pipeline (amount * stage probability) grouped strictly by currency.'
    );
  } else {
    suggestions.push(
      'Review the highest-risk open opportunity and schedule a stakeholder touchpoint within 48 hours.',
      'Run the bounded Sales Follow-Up Agent to propose an approved follow-up task.'
    );
  }

  return [
    `### Verified CRM Facts (${params.auth.role} scope)`,
    ...params.facts.map((f) => `- ${f}`),
    '',
    '### Authorized Knowledge Citations',
    ragSummary,
    '',
    '### Generated Suggestions *(AI-generated — verify before sending)*',
    ...suggestions.map((s) => `- ${s}`),
  ].join('\n');
}

export async function runAssistantChat(
  auth: AuthContext,
  input: {
    conversationId?: string;
    message: string;
    contextType: string;
    contextEntityId?: string;
  }
) {
  await assertAiEnabled(auth.organizationId);
  const started = Date.now();

  const activePrompt = await prisma.promptVersion.findFirst({
    where: { organizationId: auth.organizationId, promptKey: 'sales_assistant', isActive: true },
    orderBy: { version: 'desc' },
  });

  const promptVersionNum = activePrompt?.version ?? 1;
  const injection = detectPromptInjection(input.message);

  // Create or load conversation
  const conversation = input.conversationId
    ? await prisma.aiConversation.findFirst({
        where: { id: input.conversationId, organizationId: auth.organizationId, userId: auth.userId },
      })
    : await prisma.aiConversation.create({
        data: {
          organizationId: auth.organizationId,
          userId: auth.userId,
          title: input.message.slice(0, 80),
          contextType: input.contextType,
          contextEntityId: input.contextEntityId ?? null,
        },
      });

  if (!conversation) {
    throw new AppError(404, ErrorCode.NOT_FOUND, 'AI conversation not found');
  }

  await prisma.aiMessage.create({
    data: {
      conversationId: conversation.id,
      role: 'user',
      content: input.message,
    },
  });

  if (injection.flagged) {
    const refusalText =
      'Request blocked by ClientSphere AI security guard: prompt-injection or unauthorized data exfiltration attempt detected. Only authorized tenant CRM records may be queried.';
    const latencyMs = Date.now() - started;

    const assistantMsg = await prisma.aiMessage.create({
      data: {
        conversationId: conversation.id,
        role: 'assistant',
        content: refusalText,
        provider: 'security-guard',
        modelName: 'policy-filter-v1',
        latencyMs,
      },
    });

    await prisma.aiRequestLog.create({
      data: {
        organizationId: auth.organizationId,
        userId: auth.userId,
        provider: 'security-guard',
        modelName: 'policy-filter-v1',
        promptKey: 'sales_assistant',
        promptVersion: promptVersionNum,
        latencyMs,
        status: 'BLOCKED_INJECTION',
        injectionFlagged: true,
        errorMessage: injection.reason,
      },
    });
    metrics.recordAi(false, true);

    return {
      conversationId: conversation.id,
      message: assistantMsg,
      provider: 'security-guard',
      injectionBlocked: true,
      citations: [],
    };
  }

  const [{ facts, citations }, ragChunks] = await Promise.all([
    gatherAuthorizedCrmContext(auth, input.message, input.contextType, input.contextEntityId),
    retrieveAuthorizedKnowledge(auth, input.message, 3),
  ]);

  for (const rc of ragChunks) {
    citations.push({ type: 'KnowledgeDocument', id: rc.documentId, label: rc.title });
  }

  let providerUsed = 'deterministic-mock';
  let modelUsed = 'clientsphere-mock-v1';
  let fallbackUsed = false;
  let replyContent = '';

  if (env.aiProvider === 'openai-compatible' && env.aiApiKey) {
    try {
      const systemMsg = `${activePrompt?.systemPrompt || 'You are ClientSphere Assistant.'}\n\nAuthorized Facts:\n${facts.join('\n')}\n\nKnowledge Context:\n${ragChunks.map((r) => `[${r.title}] ${r.content}`).join('\n')}`;
      const resp = await fetch(`${env.aiBaseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.aiApiKey}`,
        },
        body: JSON.stringify({
          model: env.aiModel,
          messages: [
            { role: 'system', content: systemMsg },
            { role: 'user', content: input.message },
          ],
          temperature: 0.2,
          max_tokens: 600,
        }),
        signal: AbortSignal.timeout(env.aiTimeoutMs),
      });
      if (!resp.ok) throw new Error(`Upstream LLM status ${resp.status}`);
      const json = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const text = json.choices?.[0]?.message?.content;
      if (!text) throw new Error('Empty LLM response');
      replyContent = text;
      providerUsed = 'openai-compatible';
      modelUsed = env.aiModel;
    } catch {
      fallbackUsed = true;
      replyContent = buildDeterministicMockResponse({ auth, message: input.message, facts, ragChunks });
    }
  } else {
    replyContent = buildDeterministicMockResponse({ auth, message: input.message, facts, ragChunks });
  }

  const latencyMs = Date.now() - started;

  const assistantMsg = await prisma.aiMessage.create({
    data: {
      conversationId: conversation.id,
      role: 'assistant',
      content: replyContent,
      citations: citations as unknown as Prisma.InputJsonValue,
      provider: providerUsed,
      modelName: modelUsed,
      latencyMs,
    },
  });

  await prisma.aiRequestLog.create({
    data: {
      organizationId: auth.organizationId,
      userId: auth.userId,
      provider: providerUsed,
      modelName: modelUsed,
      promptKey: 'sales_assistant',
      promptVersion: promptVersionNum,
      inputTokens: Math.ceil(input.message.length / 4),
      outputTokens: Math.ceil(replyContent.length / 4),
      latencyMs,
      status: fallbackUsed ? 'FALLBACK_SUCCESS' : 'SUCCESS',
      fallbackUsed,
      injectionFlagged: false,
    },
  });
  metrics.recordAi(fallbackUsed, false);

  return {
    conversationId: conversation.id,
    message: assistantMsg,
    provider: providerUsed,
    modelName: modelUsed,
    fallbackUsed,
    promptVersion: promptVersionNum,
    citations,
  };
}

export async function listAiConversations(auth: AuthContext) {
  return prisma.aiConversation.findMany({
    where: { organizationId: auth.organizationId, userId: auth.userId },
    include: {
      messages: { orderBy: { createdAt: 'asc' } },
    },
    orderBy: { updatedAt: 'desc' },
    take: 20,
  });
}

export async function submitAiFeedback(auth: AuthContext, messageId: string, rating: number, comment?: string) {
  const msg = await prisma.aiMessage.findFirst({
    where: { id: messageId, conversation: { organizationId: auth.organizationId } },
  });
  if (!msg) throw new AppError(404, ErrorCode.NOT_FOUND, 'AI message not found');

  return prisma.aiFeedback.upsert({
    where: { messageId_userId: { messageId, userId: auth.userId } },
    update: { rating, comment: comment ?? null },
    create: { messageId, userId: auth.userId, rating, comment: comment ?? null },
  });
}
