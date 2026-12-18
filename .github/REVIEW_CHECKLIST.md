# ClientSphere Code Review Checklist

1. **Tenant Isolation:** Every query scopes by `req.auth.organizationId` derived strictly from verified JWT/session, never from request body or headers.
2. **RBAC & Field Restrictions:** `requirePermission(...)` is attached; `SUPPORT_USER` commercial/tax fields are stripped on the backend.
3. **Concurrency & Transactions:** Multi-entity mutations (lead conversion, duplicate merge) run inside `prisma.$transaction`; opportunity updates verify `version` and return HTTP `409` on mismatch.
4. **Currency Safety:** Monetary fields use integer minor units (`BigInt`); different currencies are never combined without explicit FX conversion.
5. **AI & Agent Safety:** Prompt-injection checks run on user input and retrieved chunks; RAG filters out `revokedAt !== null`; write tools require human `AgentApproval` and idempotency keys.
6. **Workflow Loops:** Automation outbox events propagate `lineageId`, `executionDepth`, and `dedupKey`.
