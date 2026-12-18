# ClientSphere Automated Test & Evaluation Results

**Last Verified Run:** 2026-12-18 (Against live Docker Compose PostgreSQL 16 + Redis 7 + FastAPI + Express + Next.js)

| Suite | Command | Passed | Failed | Scope & Notes |
|---|---|---|---|---|
| `@clientsphere/shared` Unit | `npm --workspace=@clientsphere/shared run test` | 2 | 0 | RBAC matrix, Support field redaction, minor currency math |
| `@clientsphere/api` Unit | `npm --workspace=@clientsphere/api run test:unit` | 5 | 0 | Prompt-injection guard, automation condition eval, HMAC signing, lead scoring, MCP registry |
| `@clientsphere/web` Unit | `npm --workspace=@clientsphere/web run test` | 2 | 0 | React Testing Library `BrandLogo`, `SafeMarkdown` XSS protection |
| `services/sales-intelligence` | `python -m pytest services/sales-intelligence/tests` | 5 | 0 | CSV formula-injection guard, normalization, checkpoints, FastAPI currency-safe forecast & auth |
| `@clientsphere/api` Integration | `npm run test:integration` | 7 | 0 | Real PostgreSQL + Redis: refresh rotation reuse detection, Support redaction, cross-tenant isolation, M2M contact-company + merge, conversion + collaboration + 409 conflict, webhook replay + CSV idempotency, automation depth cap + RAG revocation + agent approval + kill switch |
| AI Golden Evaluations | `node tests/evals/run_golden_evals.mjs` | 6 | 0 | 100% pass rate (greeting, deal risk + RAG playbook, direct injection block, cross-tenant block, revoked doc exclusion, Support scope boundary) |
| Playwright E2E (Desktop + Mobile) | `npm run test:e2e` | 12 | 0 | All 5 roles + landing page console-error check across Desktop Chromium (1440x900) and Mobile Chromium (Pixel 7) |
| Capstone Demonstration | `node scripts/run_capstone_demo.mjs` | 6/6 assertions | 0 | M2M contact-companies, unauthorized rep 403, cross-tenant 404, co-seller collaboration, 409 concurrent edit, transactional duplicate merge |
| Python Lead Benchmark | `python services/sales-intelligence/scripts/benchmark.py` | 2,000 rows | 0 | 66.93 ms for 2,000 CSV leads |
| TypeScript & ESLint & Build | `npm run typecheck && npm run lint && npm run build` | All packages | 0 | 0 errors, 0 warnings; 19 Next.js routes built |
| Backup & Restore Drill | `pg_dump` / `pg_restore` | Verified | 0 | Restored 109 leads, 72 contacts, 47 opportunities into isolated verification database |

**Total Automated Test Cases Passing:** `2 + 5 + 2 + 5 + 7 + 6 + 12 = 39` passing test cases across Vitest, pytest, AI Golden Evals, and Playwright E2E (0 failed, 0 skipped).
