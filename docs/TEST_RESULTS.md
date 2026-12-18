# ClientSphere Automated Test & Evaluation Results

**Last Verified Run:** 2026-12-18  

## 1. Completed & Verified Suites

| Suite | Command | Passed | Failed | Scope & Notes |
|---|---|---|---|---|
| `@clientsphere/shared` Unit | `npm --workspace=@clientsphere/shared run test` | 2 | 0 | RBAC permissions, Support field redaction, minor currency math |
| `@clientsphere/api` Unit | `npm --workspace=@clientsphere/api run test:unit` | 5 | 0 | Prompt-injection guard, automation condition eval, HMAC signing, lead scoring, MCP registry |
| `@clientsphere/web` Unit | `npm --workspace=@clientsphere/web run test` | 2 | 0 | React Testing Library `BrandLogo`, `SafeMarkdown` XSS protection |
| `services/sales-intelligence` | `python -m pytest services/sales-intelligence/tests` | 5 | 0 | CSV formula-injection guard, normalization, checkpoints, FastAPI currency-safe forecast & auth |
| TypeScript Checks | `npm run typecheck` | All 4 packages | 0 | `shared`, `database`, `api`, `web` |
| ESLint | `npm run lint` | All 3 linted packages | 0 | 0 errors, 0 warnings |
| Production Build | `npm run build` | All 4 packages | 0 | `shared`, `database`, `api`, `web` (19 Next.js routes) |
| Python Benchmark | `python services/sales-intelligence/scripts/benchmark.py` | 2,000 rows | 0 | 66.93 ms for 2,000 leads |

## 2. Suites Pending Live PostgreSQL, Redis & Docker Runtime

- `npm run test:integration` (`apps/api/src/api.int.test.ts`) — Blocked until Docker Desktop or PostgreSQL + Redis credentials are active in `.env`.
- `node tests/evals/run_golden_evals.mjs` — Blocked until PostgreSQL is migrated and seeded.
- `npm run test:e2e` (`tests/e2e/crm.spec.ts`) — Blocked until API + FastAPI + Web + PostgreSQL + Redis are running.
- `node scripts/run_capstone_demo.mjs` — Blocked until PostgreSQL is active.
