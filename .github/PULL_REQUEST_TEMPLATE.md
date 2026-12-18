## Summary
Describe the CRM, backend, AI, or infrastructure change and link the corresponding assessment/issue.

## Change Type
- [ ] Feature / CRM Module
- [ ] Security / RBAC / Tenant Isolation
- [ ] Database Migration (`packages/database/prisma/`)
- [ ] AI Prompt / RAG / Agent / MCP Tool Update
- [ ] CI/CD / Docker / Deployment

## Verification Checklist
- [ ] `npm run typecheck` and `npm run lint` pass
- [ ] Unit, PostgreSQL/Redis integration, and Python `pytest` suites pass
- [ ] AI golden evaluation suite passes without regression
- [ ] No secrets, credentials, or `.env` files committed
- [ ] `PROGRESS.md` and traceability docs updated if applicable
