# ClientSphere PostgreSQL Relational Architecture & ERD

## 1. Why Prisma ORM + PostgreSQL

- **Type-Safe Domain Queries**: Prisma generates strict TypeScript types matching the 48-model schema.
- **ACID Transactions**: `prisma.$transaction` guarantees atomic lead conversion, duplicate contact merges, and transactional outbox writes.
- **Database-Level Cross-Tenant Enforcement**: Key multi-entity tables (`TeamMembership`, `ContactCompany`, `PipelineStage`, `Opportunity`, `OpportunityCollaborator`, `KnowledgeChunk`, `AgentCheckpoint`, `AgentApproval`) use composite foreign keys `(entityId, organizationId)` referencing `@@unique([id, organizationId])` on parent tables. PostgreSQL physically rejects cross-tenant links.
- **Exact Monetary Arithmetic**: Monetary columns (`amountMinor`, `estimatedValueMinor`, `annualRevenueMinor`, `quotaMinor`) use integer minor currency units (`BigInt`) paired with explicit `currency` codes.
- **Persistent Vector Retrieval**: `KnowledgeChunk.embedding` stores persistent 384-dimensional `Float8[]` vectors in PostgreSQL (with `pgvector/pgvector:pg16` extension enabled in `constraints.sql` when available on host).

## 2. Core Entity-Relationship Diagram

```mermaid
erDiagram
  Organization ||--o{ Team : owns
  Organization ||--o{ User : employs
  Organization ||--o{ Lead : tracks
  Organization ||--o{ Contact : stores
  Organization ||--o{ Company : manages
  Organization ||--o{ Pipeline : defines
  Organization ||--o{ Opportunity : tracks
  Organization ||--o{ KnowledgeDocument : indexes

  Contact ||--o{ ContactCompany : belongs_to
  Company ||--o{ ContactCompany : employs
  Opportunity }o--|| Company : primary_account
  Opportunity }o--o| Contact : primary_contact
  Opportunity ||--o{ OpportunityCollaborator : shared_with
  User ||--o{ OpportunityCollaborator : collaborates
  Pipeline ||--o{ PipelineStage : contains
  Opportunity }o--|| PipelineStage : current_stage
  Opportunity ||--o{ OpportunityStageHistory : transitions
  KnowledgeDocument ||--o{ KnowledgeChunk : chunks
  AgentRun ||--o{ AgentCheckpoint : checkpoints
  AgentRun ||--o{ AgentApproval : requires
```

## 3. Indexes & Constraints

- Tenant-prefixed composite indexes on `(organizationId, ...)` across `Lead`, `Contact`, `Company`, `Opportunity`, `Activity`, `Task`, `AuditLog`, `OutboxEvent`, `KnowledgeDocument`, and `AiRequestLog`.
- `CHECK` constraints in `packages/database/prisma/constraints.sql` enforce `score BETWEEN 0 AND 100`, `probability BETWEEN 0 AND 100`, `riskScore BETWEEN 0 AND 100`, `amountMinor >= 0`, `version >= 1`, and `executionDepth >= 0`.
