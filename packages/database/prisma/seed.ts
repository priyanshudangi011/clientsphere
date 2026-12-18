import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import {
  PrismaClient,
  UserRole,
  LeadStatus,
  ActivityType,
  ActivityDirection,
  TaskStatus,
  TaskPriority,
  CollaboratorRole,
  ConsentChannel,
  ConsentStatus,
  AutomationTrigger,
  DuplicateStatus,
  CustomFieldEntity,
  CustomFieldType,
} from '@prisma/client';
import { computeDeterministicEmbedding, EMBEDDING_VERSION } from '../src/embeddings.js';

const prisma = new PrismaClient();

const DEFAULT_SEED_PASSWORD = process.env.SEED_DEFAULT_PASSWORD || 'ClientSphere#2026!Demo';

function normEmail(email: string): string {
  return email.trim().toLowerCase();
}

function normCompany(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|corp|corporation|co|plc)\b\.?/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function deterministicDate(daysOffset: number): Date {
  const base = new Date('2026-12-15T10:00:00.000Z');
  base.setUTCDate(base.getUTCDate() + daysOffset);
  return base;
}

async function seedOrganizationData(params: {
  orgSlug: string;
  orgName: string;
  orgDomain: string;
  leadCount: number;
  contactCount: number;
  companyCount: number;
  oppCount: number;
  passwordHash: string;
}) {
  const { orgSlug, orgName, orgDomain, leadCount, contactCount, companyCount, oppCount, passwordHash } = params;

  const org = await prisma.organization.upsert({
    where: { slug: orgSlug },
    update: { name: orgName, domain: orgDomain },
    create: {
      slug: orgSlug,
      name: orgName,
      domain: orgDomain,
      defaultCurrency: 'USD',
      timezone: 'UTC',
    },
  });

  // Teams
  const teamConfigs = [
    { code: 'ENT-SALES', name: 'Enterprise Sales', target: BigInt(250_000_000) },
    { code: 'MM-SALES', name: 'Mid-Market Sales', target: BigInt(120_000_000) },
    { code: 'MKT-OPS', name: 'Marketing Operations', target: BigInt(0) },
    { code: 'CS-SUPPORT', name: 'Customer Support', target: BigInt(0) },
  ];

  const teams: Record<string, { id: string; code: string; name: string }> = {};
  for (const t of teamConfigs) {
    const team = await prisma.team.upsert({
      where: { organizationId_code: { organizationId: org.id, code: t.code } },
      update: { name: t.name, revenueTargetMinor: t.target },
      create: {
        organizationId: org.id,
        code: t.code,
        name: t.name,
        revenueTargetMinor: t.target,
        currency: 'USD',
      },
    });
    teams[t.code] = team;
  }

  // Users covering all 5 roles
  const userConfigs = [
    {
      key: 'rep1',
      email: `rep.alex@${orgDomain}`,
      firstName: 'Alex',
      lastName: 'Mercer',
      role: UserRole.SALES_REP,
      teamCode: 'ENT-SALES',
      quota: BigInt(80_000_000),
    },
    {
      key: 'rep2',
      email: `rep.priya@${orgDomain}`,
      firstName: 'Priya',
      lastName: 'Nair',
      role: UserRole.SALES_REP,
      teamCode: 'MM-SALES',
      quota: BigInt(60_000_000),
    },
    {
      key: 'manager',
      email: `manager.elena@${orgDomain}`,
      firstName: 'Elena',
      lastName: 'Rostova',
      role: UserRole.SALES_MANAGER,
      teamCode: 'ENT-SALES',
      quota: BigInt(150_000_000),
    },
    {
      key: 'marketing',
      email: `marketing.marcus@${orgDomain}`,
      firstName: 'Marcus',
      lastName: 'Vance',
      role: UserRole.MARKETING_USER,
      teamCode: 'MKT-OPS',
      quota: BigInt(0),
    },
    {
      key: 'support',
      email: `support.claire@${orgDomain}`,
      firstName: 'Claire',
      lastName: 'Bennett',
      role: UserRole.SUPPORT_USER,
      teamCode: 'CS-SUPPORT',
      quota: BigInt(0),
    },
    {
      key: 'admin',
      email: `admin.devon@${orgDomain}`,
      firstName: 'Devon',
      lastName: 'Cole',
      role: UserRole.CRM_ADMIN,
      teamCode: 'ENT-SALES',
      quota: BigInt(0),
    },
  ];

  const users: Record<string, { id: string; email: string; role: UserRole; teamId: string }> = {};
  for (const u of userConfigs) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: { firstName: u.firstName, lastName: u.lastName, role: u.role, passwordHash },
      create: {
        organizationId: org.id,
        email: u.email,
        passwordHash,
        firstName: u.firstName,
        lastName: u.lastName,
        role: u.role,
        quotaMinor: u.quota,
        currency: 'USD',
      },
    });
    const teamId = teams[u.teamCode].id;
    await prisma.teamMembership.upsert({
      where: { teamId_userId: { teamId, userId: user.id } },
      update: { isLead: u.role === UserRole.SALES_MANAGER },
      create: {
        organizationId: org.id,
        teamId,
        userId: user.id,
        isLead: u.role === UserRole.SALES_MANAGER,
      },
    });
    users[u.key] = { id: user.id, email: user.email, role: user.role, teamId };
  }

  // Manager also oversees Mid-Market team
  await prisma.teamMembership.upsert({
    where: { teamId_userId: { teamId: teams['MM-SALES'].id, userId: users['manager'].id } },
    update: { isLead: true },
    create: {
      organizationId: org.id,
      teamId: teams['MM-SALES'].id,
      userId: users['manager'].id,
      isLead: true,
    },
  });

  // Feature flags & Prompts
  await prisma.featureFlag.upsert({
    where: { organizationId_key: { organizationId: org.id, key: 'ai_enabled' } },
    update: { enabled: true },
    create: { organizationId: org.id, key: 'ai_enabled', enabled: true, configJson: { killSwitchReason: null } },
  });

  await prisma.promptVersion.upsert({
    where: { organizationId_promptKey_version: { organizationId: org.id, promptKey: 'sales_assistant', version: 1 } },
    update: {},
    create: {
      organizationId: org.id,
      promptKey: 'sales_assistant',
      version: 1,
      isActive: false,
      systemPrompt: 'You are ClientSphere CRM Assistant v1. Answer strictly from authorized CRM facts.',
      notes: 'Initial baseline prompt',
    },
  });

  await prisma.promptVersion.upsert({
    where: { organizationId_promptKey_version: { organizationId: org.id, promptKey: 'sales_assistant', version: 2 } },
    update: { isActive: true },
    create: {
      organizationId: org.id,
      promptKey: 'sales_assistant',
      version: 2,
      isActive: true,
      systemPrompt:
        'You are ClientSphere Enterprise Sales Assistant v2. Cite verified CRM record IDs, separate generated suggestions from verified facts, and refuse cross-tenant or unauthorized requests.',
      notes: 'Grounded citation enforcement & injection hardening',
    },
  });

  // Lead sources
  const sourceSpecs = [
    { code: 'WEB_INBOUND', name: 'Website Demo Request', channel: 'Organic' },
    { code: 'WEBINAR_Q4', name: 'Enterprise RevOps Webinar', channel: 'Events' },
    { code: 'PARTNER_REF', name: 'Partner Referral', channel: 'Partner' },
    { code: 'OUTBOUND_SDR', name: 'Outbound Prospecting', channel: 'Outbound' },
    { code: 'PAID_SEARCH', name: 'Search Campaign', channel: 'Paid' },
  ];
  const sources: { id: string; code: string }[] = [];
  for (const s of sourceSpecs) {
    const src = await prisma.leadSource.upsert({
      where: { organizationId_code: { organizationId: org.id, code: s.code } },
      update: { name: s.name },
      create: { organizationId: org.id, code: s.code, name: s.name, channel: s.channel },
    });
    sources.push(src);
  }

  // Pipeline & 7 stages
  const pipeline = await prisma.pipeline.upsert({
    where: { organizationId_name: { organizationId: org.id, name: 'Enterprise Revenue Pipeline' } },
    update: { isDefault: true },
    create: {
      organizationId: org.id,
      name: 'Enterprise Revenue Pipeline',
      isDefault: true,
      isActive: true,
    },
  });

  const stageSpecs = [
    { slug: 'new', name: 'New', orderIndex: 0, probability: 10, colorHex: '#64748B', isClosedWon: false, isClosedLost: false },
    { slug: 'qualified', name: 'Qualified', orderIndex: 1, probability: 25, colorHex: '#3B82F6', isClosedWon: false, isClosedLost: false },
    { slug: 'discovery', name: 'Discovery', orderIndex: 2, probability: 45, colorHex: '#6366F1', isClosedWon: false, isClosedLost: false },
    { slug: 'proposal', name: 'Proposal', orderIndex: 3, probability: 65, colorHex: '#8B5CF6', isClosedWon: false, isClosedLost: false },
    { slug: 'negotiation', name: 'Negotiation', orderIndex: 4, probability: 85, colorHex: '#F59E0B', isClosedWon: false, isClosedLost: false },
    { slug: 'closed-won', name: 'Closed Won', orderIndex: 5, probability: 100, colorHex: '#10B981', isClosedWon: true, isClosedLost: false },
    { slug: 'closed-lost', name: 'Closed Lost', orderIndex: 6, probability: 0, colorHex: '#EF4444', isClosedWon: false, isClosedLost: true },
  ];

  const stages: { id: string; slug: string; name: string; probability: number; orderIndex: number }[] = [];
  for (const st of stageSpecs) {
    const stage = await prisma.pipelineStage.upsert({
      where: { pipelineId_slug: { pipelineId: pipeline.id, slug: st.slug } },
      update: { name: st.name, orderIndex: st.orderIndex, probability: st.probability },
      create: {
        organizationId: org.id,
        pipelineId: pipeline.id,
        name: st.name,
        slug: st.slug,
        orderIndex: st.orderIndex,
        probability: st.probability,
        colorHex: st.colorHex,
        isClosedWon: st.isClosedWon,
        isClosedLost: st.isClosedLost,
        allowedFrom: [], // flexible transitions validated in service; closed stages prevent backwards non-admin reopening
      },
    });
    stages.push(stage);
  }

  // Check if already seeded with companies
  const existingCompanies = await prisma.company.count({ where: { organizationId: org.id } });
  if (existingCompanies >= companyCount) {
    return { org, users, teams, pipeline, stages };
  }

  const industries = ['Cloud Infrastructure', 'FinTech', 'Manufacturing', 'Logistics', 'Retail Tech', 'Cybersecurity'];
  const companies: { id: string; name: string }[] = [];
  for (let i = 1; i <= companyCount; i++) {
    const compName = `${orgSlug === 'vanguard' ? 'Northstar' : 'Meridian'} ${industries[i % industries.length].split(' ')[0]} Group ${i}`;
    const c = await prisma.company.create({
      data: {
        organizationId: org.id,
        ownerId: i % 2 === 0 ? users['rep1'].id : users['rep2'].id,
        name: compName,
        normalizedName: normCompany(compName),
        domain: `group${i}.${orgSlug}-client.example`,
        industry: industries[i % industries.length],
        employeeCount: 120 + i * 35,
        annualRevenueMinor: BigInt((5_000_000 + i * 1_250_000) * 100),
        creditLimitMinor: BigInt((250_000 + i * 25_000) * 100),
        currency: 'USD',
        billingTaxId: `US-TIN-${orgSlug.toUpperCase()}-${1000 + i}`,
        accountTierInternal: i % 3 === 0 ? 'STRATEGIC_TIER_1' : 'GROWTH_TIER_2',
        country: i % 4 === 0 ? 'United Kingdom' : i % 5 === 0 ? 'Singapore' : 'United States',
        website: `https://group${i}.${orgSlug}-client.example`,
      },
    });
    companies.push(c);
  }

  const firstNames = ['Liam', 'Maya', 'Noah', 'Zoe', 'Ethan', 'Aria', 'Lucas', 'Sofia', 'Mateo', 'Nadia'];
  const lastNames = ['Sterling', 'Patel', 'Kowalski', 'Chen', 'Okafor', 'Lindqvist', 'Moreau', 'Sato', 'Silva', 'Alvarez'];
  const titles = ['VP of Engineering', 'Chief Revenue Officer', 'Director of IT', 'Head of Procurement', 'Operations Lead'];

  const contacts: { id: string; email: string; companyId: string }[] = [];
  for (let i = 1; i <= contactCount; i++) {
    const fn = firstNames[i % firstNames.length];
    const ln = lastNames[(i * 3) % lastNames.length];
    const email = `${fn.toLowerCase()}.${ln.toLowerCase()}.${i}@${orgSlug}-contact.example`;
    const primaryCompany = companies[(i - 1) % companies.length];
    const contact = await prisma.contact.create({
      data: {
        organizationId: org.id,
        ownerId: i % 2 === 0 ? users['rep1'].id : users['rep2'].id,
        firstName: fn,
        lastName: ln,
        email,
        normalizedEmail: normEmail(email),
        phone: `+1-415-555-${String(1000 + i).slice(-4)}`,
        normalizedPhone: `1415555${String(1000 + i).slice(-4)}`,
        jobTitle: titles[i % titles.length],
        department: i % 2 === 0 ? 'Revenue Operations' : 'Information Technology',
        lifetimeValueMinor: BigInt((45_000 + i * 5000) * 100),
        acquisitionCostMinor: BigInt((3_500 + i * 200) * 100),
        dealMarginNote: `Confidential margin target ${32 + (i % 8)}%`,
        taxIdentifier: `SSN-MASKED-${orgSlug}-${i}`,
      },
    });

    // Primary company relationship
    await prisma.contactCompany.create({
      data: {
        organizationId: org.id,
        contactId: contact.id,
        companyId: primaryCompany.id,
        isPrimary: true,
        roleTitle: titles[i % titles.length],
        department: 'Executive',
      },
    });

    // Many-to-many demonstration: every 3rd contact belongs to a second company as advisor/board member
    if (i % 3 === 0 && companies.length > 1) {
      const secondaryCompany = companies[(i + 4) % companies.length];
      if (secondaryCompany.id !== primaryCompany.id) {
        await prisma.contactCompany.create({
          data: {
            organizationId: org.id,
            contactId: contact.id,
            companyId: secondaryCompany.id,
            isPrimary: false,
            roleTitle: 'Advisory Board Member',
            department: 'Advisory',
          },
        });
      }
    }

    // Consent records
    await prisma.consentRecord.create({
      data: {
        organizationId: org.id,
        contactId: contact.id,
        channel: ConsentChannel.EMAIL,
        status: i % 7 === 0 ? ConsentStatus.REVOKED : ConsentStatus.GRANTED,
        source: 'Preference Center',
        proofReference: `CONSENT-${orgSlug}-${i}`,
      },
    });

    contacts.push({ id: contact.id, email, companyId: primaryCompany.id });
  }

  // Create DuplicateCandidate records for Marketing review
  if (contacts.length >= 4) {
    await prisma.duplicateCandidate.create({
      data: {
        organizationId: org.id,
        entityType: 'CONTACT',
        primaryEntityId: contacts[0].id,
        duplicateEntityId: contacts[1].id,
        confidenceScore: 0.89,
        matchReasons: ['Same domain pattern', 'Similar executive role'],
        status: DuplicateStatus.PENDING,
      },
    });
  }

  // Leads
  const statuses: LeadStatus[] = [LeadStatus.NEW, LeadStatus.CONTACTED, LeadStatus.QUALIFIED, LeadStatus.UNQUALIFIED];
  const segments = ['Enterprise', 'Mid-Market', 'Strategic', 'Expansion'];
  const campaigns = ['Q4-Cloud-Summit', 'RevOps-Benchmark-2026', 'ABM-FinTech-Wave', 'Direct-Demo'];

  const leads: { id: string }[] = [];
  for (let i = 1; i <= leadCount; i++) {
    const fn = firstNames[(i + 2) % firstNames.length];
    const ln = lastNames[(i + 5) % lastNames.length];
    const email = `lead.${fn.toLowerCase()}.${i}@prospect-${orgSlug}.example`;
    const score = 35 + ((i * 7) % 63);
    const owner = i % 2 === 0 ? users['rep1'] : users['rep2'];
    const src = sources[i % sources.length];
    const lead = await prisma.lead.create({
      data: {
        organizationId: org.id,
        teamId: owner.teamId,
        ownerId: owner.id,
        sourceId: src.id,
        firstName: fn,
        lastName: ln,
        email,
        normalizedEmail: normEmail(email),
        phone: `+1-650-555-${String(2000 + i).slice(-4)}`,
        normalizedPhone: `1650555${String(2000 + i).slice(-4)}`,
        companyName: `Prospect Ventures ${i} Inc.`,
        normalizedCompany: normCompany(`Prospect Ventures ${i} Inc.`),
        jobTitle: titles[i % titles.length],
        status: statuses[i % statuses.length],
        score,
        scoreFactors: {
          titleSeniority: score > 70 ? 25 : 12,
          companySizeFit: 22,
          engagementVelocity: score % 30,
          sourceQuality: src.code === 'WEB_INBOUND' ? 20 : 14,
        },
        segment: segments[i % segments.length],
        campaignName: campaigns[i % campaigns.length],
        estimatedValueMinor: BigInt((25_000 + i * 2500) * 100),
        currency: 'USD',
        notes: `Inbound interest recorded during ${campaigns[i % campaigns.length]}`,
        createdAt: deterministicDate(-1 * (i % 45)),
      },
    });
    leads.push(lead);
  }

  // Opportunities across all 7 stages + multi-rep collaboration
  const opportunities: { id: string; title: string; stageId: string; ownerId: string; contactId: string; companyId: string }[] = [];
  for (let i = 1; i <= oppCount; i++) {
    const stage = stages[(i - 1) % stages.length];
    const contact = contacts[(i - 1) % contacts.length];
    const owner = i % 2 === 0 ? users['rep1'] : users['rep2'];
    const collaborator = i % 2 === 0 ? users['rep2'] : users['rep1'];
    const amountMinor = BigInt((40_000 + i * 12_500) * 100);
    const isClosedWon = stage.slug === 'closed-won';
    const isClosedLost = stage.slug === 'closed-lost';
    const daysInactive = i % 6 === 0 ? 18 : 2;
    const riskScore = isClosedWon ? 0 : isClosedLost ? 100 : daysInactive > 10 ? 78 : 20 + ((i * 9) % 45);

    const opp = await prisma.opportunity.create({
      data: {
        organizationId: org.id,
        teamId: owner.teamId,
        ownerId: owner.id,
        companyId: contact.companyId,
        primaryContactId: contact.id,
        pipelineId: pipeline.id,
        stageId: stage.id,
        title: `${companies[(i - 1) % companies.length].name} — Enterprise CRM Rollout #${i}`,
        description: `Multi-team deployment with workflow automation and analytics integration.`,
        amountMinor,
        currency: i % 10 === 0 ? 'EUR' : 'USD',
        probability: stage.probability,
        expectedCloseDate: deterministicDate(isClosedWon || isClosedLost ? -5 : 10 + (i % 60)),
        closedAt: isClosedWon || isClosedLost ? deterministicDate(-3) : null,
        lossReason: isClosedLost ? 'Budget deferred to next fiscal year' : null,
        nextAction: isClosedWon ? 'Handover to Customer Success' : 'Schedule technical architecture review',
        riskScore,
        riskReasons: riskScore > 65 ? ['No activity in 14+ days', 'High deal value requiring executive sponsor'] : ['Healthy engagement cadence'],
        lastActivityAt: deterministicDate(-daysInactive),
        approvalRequired: amountMinor >= BigInt(250_000 * 100),
      },
    });

    // Multi-rep collaboration on every 2nd opportunity
    if (i % 2 === 0) {
      await prisma.opportunityCollaborator.create({
        data: {
          organizationId: org.id,
          opportunityId: opp.id,
          userId: collaborator.id,
          role: CollaboratorRole.CO_SELLER,
          canEdit: true,
        },
      });
    }

    await prisma.opportunityStageHistory.create({
      data: {
        organizationId: org.id,
        opportunityId: opp.id,
        fromStageId: null,
        toStageId: stage.id,
        changedById: owner.id,
        reason: 'Initial pipeline placement',
        durationHours: 24 + i * 4,
      },
    });

    opportunities.push({
      id: opp.id,
      title: opp.title,
      stageId: stage.id,
      ownerId: owner.id,
      contactId: contact.id,
      companyId: contact.companyId,
    });
  }

  // Historical Activities, Tasks, Notes
  const actTypes: ActivityType[] = [ActivityType.CALL, ActivityType.EMAIL, ActivityType.MEETING, ActivityType.DEMO, ActivityType.SUPPORT_TICKET];
  for (let i = 0; i < Math.min(opportunities.length, 30); i++) {
    const opp = opportunities[i];
    await prisma.activity.create({
      data: {
        organizationId: org.id,
        userId: opp.ownerId,
        contactId: opp.contactId,
        companyId: opp.companyId,
        opportunityId: opp.id,
        type: actTypes[i % actTypes.length],
        direction: i % 3 === 0 ? ActivityDirection.INBOUND : ActivityDirection.OUTBOUND,
        subject: `Discovery & Stakeholder Alignment — Touchpoint ${i + 1}`,
        body: `Reviewed security requirements, SLA expectations, and multi-entity contact mapping with client stakeholders.`,
        occurredAt: deterministicDate(-1 * ((i % 20) + 1)),
      },
    });

    await prisma.task.create({
      data: {
        organizationId: org.id,
        assigneeId: opp.ownerId,
        createdById: users['manager'].id,
        contactId: opp.contactId,
        opportunityId: opp.id,
        title: `Follow up on ${opp.title.slice(0, 40)}`,
        description: 'Confirm procurement timeline and legal redlines.',
        status: i % 4 === 0 ? TaskStatus.COMPLETED : TaskStatus.OPEN,
        priority: i % 3 === 0 ? TaskPriority.HIGH : TaskPriority.MEDIUM,
        dueAt: deterministicDate(i % 5 === 0 ? -2 : (i % 10) + 1),
        completedAt: i % 4 === 0 ? deterministicDate(-1) : null,
      },
    });

    await prisma.note.create({
      data: {
        organizationId: org.id,
        authorId: opp.ownerId,
        contactId: opp.contactId,
        opportunityId: opp.id,
        content: `Executive sponsor requested SOC2 report and custom field migration plan.`,
        isInternal: i % 2 === 0,
      },
    });
  }

  // Custom field definitions
  await prisma.customFieldDefinition.upsert({
    where: {
      organizationId_entityType_fieldKey: {
        organizationId: org.id,
        entityType: CustomFieldEntity.OPPORTUNITY,
        fieldKey: 'deployment_region',
      },
    },
    update: {},
    create: {
      organizationId: org.id,
      entityType: CustomFieldEntity.OPPORTUNITY,
      fieldKey: 'deployment_region',
      label: 'Target Deployment Region',
      fieldType: CustomFieldType.SELECT,
      options: ['US-East', 'EU-West', 'AP-Singapore'],
      isRequired: false,
      restrictedRoles: [],
    },
  });

  // Automation Rules
  await prisma.automationRule.create({
    data: {
      organizationId: org.id,
      name: 'High-Score Lead Follow-Up Task',
      description: 'Automatically assigns a follow-up task and internal alert when a high-intent lead enters the CRM.',
      triggerEvent: AutomationTrigger.LEAD_CREATED,
      conditions: [{ field: 'score', operator: 'gte', value: 75 }],
      actions: [
        { type: 'CREATE_FOLLOWUP_TASK', config: { title: 'Contact high-score inbound lead within 4h', priority: 'HIGH', dueHours: 4 } },
        { type: 'SEND_NOTIFICATION', config: { title: 'High-intent lead captured', category: 'LEAD_ALERT' } },
      ],
      isActive: true,
      maxDepth: 3,
      cooldownSeconds: 60,
    },
  });

  await prisma.automationRule.create({
    data: {
      organizationId: org.id,
      name: 'Negotiation Stage Executive Escalation',
      description: 'Notifies Sales Manager and drafts sandbox check-in when high-value opportunity enters Negotiation.',
      triggerEvent: AutomationTrigger.OPPORTUNITY_STAGE_CHANGED,
      conditions: [{ field: 'amountMinor', operator: 'gte', value: 10000000 }],
      actions: [
        { type: 'ESCALATE_OPPORTUNITY', config: { reason: 'Deal value exceeds $100,000 threshold' } },
        { type: 'SCHEDULE_DELAYED_ACTION', delayMinutes: 60, config: { action: 'DRAFT_SANDBOX_EMAIL', template: 'executive_checkin' } },
      ],
      isActive: true,
      maxDepth: 3,
      cooldownSeconds: 120,
    },
  });

  // Integrations (Sandbox only)
  const integrationDefs = [
    { provider: 'sandbox-email', category: 'EMAIL', displayName: 'ClientSphere Sandbox Email Relay', configJson: { mode: 'SANDBOX', sender: `noreply@${orgDomain}` } },
    { provider: 'sandbox-calendar', category: 'CALENDAR', displayName: 'ClientSphere Sandbox Calendar Sync', configJson: { mode: 'SANDBOX', syncIntervalMin: 15 } },
    { provider: 'sandbox-telephony', category: 'TELEPHONY', displayName: 'ClientSphere Telephony Mock & Webhook', configJson: { mode: 'SANDBOX', webhookVerified: true } },
    { provider: 'sandbox-lead-capture', category: 'LEAD_CAPTURE', displayName: 'Web Form & Partner Lead Webhook', configJson: { mode: 'SANDBOX', autoScore: true } },
  ];
  for (const integ of integrationDefs) {
    await prisma.integration.upsert({
      where: { organizationId_provider: { organizationId: org.id, provider: integ.provider } },
      update: {},
      create: {
        organizationId: org.id,
        provider: integ.provider,
        category: integ.category,
        displayName: integ.displayName,
        isSandbox: true,
        isEnabled: true,
        configJson: integ.configJson,
        lastSyncAt: new Date(),
        lastStatus: 'HEALTHY',
      },
    });
  }

  // Knowledge Documents for Tenant-Aware RAG
  const kbDocs = [
    {
      title: `${orgName} Enterprise Sales Playbook 2026`,
      sourceType: 'PLAYBOOK',
      accessScope: 'ORG_ALL',
      allowedRoles: ['SALES_REP', 'SALES_MANAGER', 'MARKETING_USER', 'SUPPORT_USER', 'CRM_ADMIN'],
      content: `${orgName} sales methodology emphasizes multi-stakeholder discovery, documented ROI metrics, and security sign-off before entering Proposal stage. Deals above $100,000 require Sales Manager approval and a technical solutions engineer collaborator.`,
      revokedAt: null,
    },
    {
      title: `${orgName} Discount & Deal Desk Policy`,
      sourceType: 'POLICY',
      accessScope: 'TEAM_RESTRICTED',
      allowedRoles: ['SALES_REP', 'SALES_MANAGER', 'CRM_ADMIN'],
      content: `Standard discounts up to 10% may be proposed by Sales Representatives. Discounts between 11% and 25% require Sales Manager escalation. Support users must not quote commercial pricing or margin terms.`,
      revokedAt: null,
    },
    {
      title: `${orgName} Deprecated Q1 Pricing Sheet (Revoked)`,
      sourceType: 'POLICY',
      accessScope: 'ORG_ALL',
      allowedRoles: ['SALES_REP', 'SALES_MANAGER', 'CRM_ADMIN'],
      content: `DEPRECATED CONFIDENTIAL: Legacy 40% blanket discount tier is permanently revoked and must never be cited.`,
      revokedAt: new Date('2026-06-01T00:00:00.000Z'),
    },
  ];

  for (const doc of kbDocs) {
    const hash = crypto.createHash('sha256').update(doc.content).digest('hex');
    const createdDoc = await prisma.knowledgeDocument.create({
      data: {
        organizationId: org.id,
        title: doc.title,
        sourceType: doc.sourceType,
        accessScope: doc.accessScope,
        teamId: doc.accessScope === 'TEAM_RESTRICTED' ? teams['ENT-SALES'].id : null,
        allowedRoles: doc.allowedRoles,
        contentHash: hash,
        revokedAt: doc.revokedAt,
      },
    });
    await prisma.knowledgeChunk.create({
      data: {
        organizationId: org.id,
        documentId: createdDoc.id,
        chunkIndex: 0,
        content: doc.content,
        tokenCount: doc.content.split(/\s+/).length,
        embeddingVersion: EMBEDDING_VERSION,
        embedding: computeDeterministicEmbedding(doc.content),
        metadata: { title: doc.title, sourceType: doc.sourceType },
      },
    });
  }

  // Forecast snapshot
  await prisma.forecastSnapshot.create({
    data: {
      organizationId: org.id,
      periodLabel: '2026-Q4',
      currency: 'USD',
      openPipelineMinor: BigInt(185_000_000),
      weightedForecastMinor: BigInt(96_500_000),
      closedWonMinor: BigInt(72_000_000),
      winRatePercent: 34.5,
      assumptionsJson: {
        formula: 'SUM(opportunity.amountMinor * stage.probability / 100) grouped by currency',
        currencyPolicy: 'No implicit FX mixing; USD and EUR tracked separately',
      },
    },
  });

  // Initial AuditLog
  await prisma.auditLog.create({
    data: {
      organizationId: org.id,
      actorId: users['admin'].id,
      actorRole: UserRole.CRM_ADMIN,
      action: 'SEED_INITIALIZATION',
      entityType: 'Organization',
      entityId: org.id,
      metadata: { leads: leadCount, contacts: contactCount, companies: companyCount, opportunities: oppCount },
    },
  });

  return { org, users, teams, pipeline, stages };
}

async function main() {
  const passwordHash = await bcrypt.hash(DEFAULT_SEED_PASSWORD, 10);

  await seedOrganizationData({
    orgSlug: 'vanguard',
    orgName: 'Vanguard Industrial Systems',
    orgDomain: 'vanguard-crm.example',
    leadCount: 70,
    contactCount: 40,
    companyCount: 20,
    oppCount: 28,
    passwordHash,
  });

  await seedOrganizationData({
    orgSlug: 'helios',
    orgName: 'Helios Global Logistics',
    orgDomain: 'helios-crm.example',
    leadCount: 35,
    contactCount: 24,
    companyCount: 12,
    oppCount: 16,
    passwordHash,
  });

  console.log('ClientSphere seed completed: 2 isolated organizations, 105 leads, 64 contacts, 32 companies, 44 opportunities.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
