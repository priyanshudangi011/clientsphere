# ClientSphere System Architecture

## 1. High-Level Service Topology

```mermaid
flowchart LR
  User["Browser / Client"] --> Web["Next.js App Router (apps/web)"]
  Web -->|"REST /api/v1 (JWT + HttpOnly Cookies)"| API["Express API (apps/api)"]
  API -->|"Prisma + Transactions"| PG["PostgreSQL 16 (System of Record)"]
  API -->|"Outbox + BullMQ"| Redis["Redis / BullMQ"]
  Worker["Automation Worker (apps/api/dist/worker.js)"] --> Redis
  Worker --> PG
  API -->|"X-Service-Token"| Intel["FastAPI Sales Intelligence (services/sales-intelligence)"]
  API -->|"Provider-Agnostic AI + RAG + MCP"| LLM["Deterministic Mock / OpenAI-Compatible"]
```

## 2. Authoritative Ownership & Boundaries

- **Express (`apps/api`)** owns authentication, RBAC, tenant scoping, transactions, optimistic concurrency, workflow triggers, AI orchestration, and MCP governance.
- **PostgreSQL (`packages/database`)** is the single system of record. No in-memory store or JSON snapshot is used for production state.
- **FastAPI (`services/sales-intelligence`)** performs bounded stateless lead CSV normalization/scoring and currency-separated sales intelligence calculations under `asyncio.Semaphore` concurrency bounds and timeouts.
- **Redis & BullMQ** execute asynchronous and delayed automation steps fed by the **Transactional Outbox** (`OutboxEvent`), ensuring zero lost events on crashes.

## 3. Data Flow & Concurrency Control

1. Business writes commit domain changes + `AuditLog` + `OutboxEvent` inside a single `prisma.$transaction`.
2. Opportunity updates and Kanban stage transitions check `version` (`WHERE id = ... AND organizationId = ... AND version = expectedVersion`), returning `HTTP 409 STALE_VERSION` with the latest `serverRecord` on conflict.
3. Outbox poller acquires a distributed Redis `NX PX` lock before dispatching matching `AutomationRule` executions into BullMQ with `lineageId`, `executionDepth`, and `dedupKey`.
