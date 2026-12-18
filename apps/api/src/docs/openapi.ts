export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'ClientSphere Enterprise CRM API',
    version: '1.0.0',
    description:
      'Versioned REST API (/api/v1) for ClientSphere CRM, Sales Pipeline, Workflow Automation, AI RAG Assistant, Stateful Agents, and Controlled MCP Tools.',
    contact: { name: 'Priyanshu Dangi', url: 'https://github.com/priyanshudangi011/clientsphere' },
  },
  servers: [{ url: '/api/v1', description: 'ClientSphere REST API v1' }],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/health': { get: { summary: 'API & Dependency Health', responses: { '200': { description: 'Healthy' } } } },
    '/auth/login': { post: { summary: 'Authenticate user and issue JWT + Refresh Cookie', responses: { '200': { description: 'Authenticated' } } } },
    '/auth/refresh': { post: { summary: 'Rotate refresh token with reuse detection', responses: { '200': { description: 'Rotated' } } } },
    '/auth/logout': { post: { summary: 'Revoke active session', responses: { '200': { description: 'Logged out' } } } },
    '/auth/me': { get: { summary: 'Current user profile & tenant memberships', responses: { '200': { description: 'Profile' } } } },
    '/dashboard/overview': { get: { summary: 'Role-scoped CRM KPIs & charts', responses: { '200': { description: 'Overview' } } } },
    '/leads': {
      get: { summary: 'List paginated leads', responses: { '200': { description: 'Lead list' } } },
      post: { summary: 'Create & score lead', responses: { '201': { description: 'Created' } } },
    },
    '/leads/{id}/convert': { post: { summary: 'Transactional lead conversion to Contact + Company + Opportunity', responses: { '200': { description: 'Converted' } } } },
    '/leads/import': { post: { summary: 'CSV lead import (dry-run & commit via Python processor)', responses: { '200': { description: 'Import result' } } } },
    '/contacts': {
      get: { summary: 'List authorized contacts (role field restrictions applied)', responses: { '200': { description: 'Contact list' } } },
      post: { summary: 'Create contact with company links', responses: { '201': { description: 'Created' } } },
    },
    '/contacts/{id}': { get: { summary: 'Get contact detail & multi-company links', responses: { '200': { description: 'Detail' } } } },
    '/contacts/{id}/companies': { post: { summary: 'Link contact to an additional company (M2M)', responses: { '200': { description: 'Linked' } } } },
    '/duplicates/merge': { post: { summary: 'Transactional duplicate contact merge preserving associations & audit', responses: { '200': { description: 'Merged' } } } },
    '/companies': {
      get: { summary: 'List companies', responses: { '200': { description: 'Companies' } } },
      post: { summary: 'Create company', responses: { '201': { description: 'Created' } } },
    },
    '/opportunities': {
      get: { summary: 'List authorized opportunities', responses: { '200': { description: 'Opportunities' } } },
      post: { summary: 'Create opportunity', responses: { '201': { description: 'Created' } } },
    },
    '/opportunities/{id}': {
      get: { summary: 'Get opportunity detail', responses: { '200': { description: 'Detail' } } },
      patch: { summary: 'Update opportunity with optimistic concurrency (409 on stale version)', responses: { '200': { description: 'Updated' }, '409': { description: 'Stale version conflict' } } },
    },
    '/opportunities/{id}/stage': {
      post: { summary: 'Move pipeline stage with optimistic concurrency & audit history', responses: { '200': { description: 'Moved' }, '409': { description: 'Stale version conflict' } } },
    },
    '/opportunities/{id}/collaborators': { post: { summary: 'Add co-seller collaborator to opportunity', responses: { '200': { description: 'Added' } } } },
    '/automations': {
      get: { summary: 'List automation rules & execution history', responses: { '200': { description: 'Automations' } } },
      post: { summary: 'Create trigger-condition-action automation rule', responses: { '201': { description: 'Created' } } },
    },
    '/analytics/intelligence': { get: { summary: 'Sales intelligence & weighted currency-safe forecast (FastAPI)', responses: { '200': { description: 'Forecast' } } } },
    '/integrations/webhooks/{orgSlug}/{provider}': { post: { summary: 'Signed HMAC webhook ingestion with replay prevention', responses: { '200': { description: 'Processed' } } } },
    '/ai/chat': { post: { summary: 'AI Sales Assistant with tenant-aware RAG & prompt-injection guard', responses: { '200': { description: 'Assistant reply' } } } },
    '/agents/runs': {
      get: { summary: 'List stateful agent runs & checkpoints', responses: { '200': { description: 'Runs' } } },
      post: { summary: 'Start bounded sales follow-up agent', responses: { '201': { description: 'Started & awaiting approval' } } },
    },
    '/agents/approvals/{approvalId}/decision': { post: { summary: 'Approve or reject agent write action idempotently', responses: { '200': { description: 'Decision executed' } } } },
    '/mcp': { post: { summary: 'Controlled MCP JSON-RPC 2.0 endpoint (tools/list, tools/call)', responses: { '200': { description: 'MCP result' } } } },
    '/admin/observability': { get: { summary: 'System, Redis, Queue & AI observability telemetry', responses: { '200': { description: 'Metrics' } } } },
  },
};
