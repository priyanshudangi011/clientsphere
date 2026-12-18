# ClientSphere Viva Preparation Guide

## Key Architectural Questions & Concise Answers

1. **Why is Express the authoritative API instead of FastAPI?**
   Express owns authentication, RBAC, tenant scoping, Prisma ACID transactions, optimistic concurrency, outbox publishing, and AI/MCP governance. FastAPI is isolated as a bounded stateless compute service for Python CSV normalization/scoring and currency-safe analytics.
2. **How do you guarantee cross-tenant isolation?**
   At three layers: (a) `organizationId` is extracted solely from the verified JWT session in `requireAuth`, never from request payloads; (b) every Prisma query scopes by `organizationId`; (c) PostgreSQL composite foreign keys `(entityId, organizationId)` reject cross-tenant links at the database level.
3. **How do concurrent edits on the Kanban board avoid lost updates?**
   Every `Opportunity` carries an integer `version`. Stage moves and edits execute `updateMany({ where: { id, organizationId, version } })`. Stale versions return HTTP `409 STALE_VERSION` with `serverRecord`, triggering a conflict resolution dialog in the UI.
4. **How do you prevent infinite workflow automation loops?**
   Every `OutboxEvent` and `AutomationExecution` tracks `lineageId`, `executionDepth`, and a `SHA-256` `dedupKey`. Dispatch skips rules once `executionDepth >= rule.maxDepth`.
5. **How does the AI agent stay safe on write actions?**
   The agent executes a bounded state machine persisted via PostgreSQL `AgentCheckpoint`s (`maxSteps=10`, `maxToolCalls=6`). Consequential writes require an `AgentApproval` record approved by an authorized human, enforced idempotently in `create_approved_followup_task`.
6. **How is CSV formula injection prevented?**
   `sanitize_csv_cell` prefixes any exported cell starting with `=`, `+`, `-`, `@`, `\t`, or `\r` with a single quote `'`.
