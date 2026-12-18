# ClientSphere — Enterprise CRM, Sales Pipeline & Workflow Automation Platform

**Developer:** Priyanshu Dangi  
**Repository:** https://github.com/priyanshudangi011/clientsphere  

ClientSphere is a multi-tenant enterprise CRM platform combining a Next.js App Router frontend, an Express TypeScript REST API (`/api/v1`), a PostgreSQL + Prisma relational database, a Redis + BullMQ transactional outbox workflow engine, a typed Python CSV lead processor & FastAPI sales intelligence service, and a tenant-aware AI assistant with persistent RAG, a bounded stateful follow-up agent, and a controlled MCP tool server.

## Architecture Overview

- **`apps/web`**: Next.js 14 App Router, React, TypeScript, Tailwind CSS, TanStack Query, React Hook Form + Zod, Recharts, accessible `@dnd-kit` Kanban with optimistic concurrency (`409 Conflict` resolution), Lucide icons, light/dark themes.
- **`apps/api`**: Node.js, Express.js, TypeScript, JWT + refresh token rotation with family reuse detection, RBAC + backend field-level redaction, transactional lead conversion & duplicate merge, BullMQ + transactional outbox automation, HMAC signed webhooks, tenant-aware RAG, stateful agent state machine, and controlled MCP tools.
- **`packages/database`**: PostgreSQL + Prisma ORM (48 normalized models, composite tenant FKs, `CHECK` constraints, integer minor currency units, persistent 384-d embeddings, synthetic multi-org seed).
- **`packages/shared`**: Shared RBAC matrix, field-level restriction rules, exact minor-currency arithmetic, Zod validation schemas, API error envelopes.
- **`services/sales-intelligence`**: Typed Python 3.11 package, CLI, and FastAPI service for CSV lead normalization/scoring (with CSV formula-injection defense) and currency-safe sales intelligence & forecasting.

## Five Role-Based Workspaces

| Role | Seeded Account (`vanguard`) | Capabilities |
|---|---|---|
| `SALES_REP` | `rep.alex@vanguard-crm.example` | Personal leads, contacts/companies, owned & collaborated deals, Kanban, tasks, AI assistant & agent |
| `SALES_MANAGER` | `manager.elena@vanguard-crm.example` | Team overview, forecasting, lead assignment, opportunity collaboration, deal risk, approvals |
| `MARKETING_USER` | `marketing.marcus@vanguard-crm.example` | Lead capture, CSV import wizard, segmentation, explainable scoring, duplicate merges, consent |
| `SUPPORT_USER` | `support.claire@vanguard-crm.example` | Authorized customer profiles, notes, support tasks, backend-enforced commercial field redaction |
| `CRM_ADMIN` | `admin.devon@vanguard-crm.example` | Users/teams/roles, custom fields, automations, audit logs, AI observability, kill switch, prompt rollback |

## Quick Start (Local / Docker)

```bash
cp .env.example .env
docker compose up --build
```

- Web UI: `http://localhost:3000`
- Express API & Swagger Docs: `http://localhost:4000/api/v1/docs`
- FastAPI Sales Intelligence Docs: `http://localhost:8000/docs`
