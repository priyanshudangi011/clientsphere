# ClientSphere AI, RAG, Stateful Agent & MCP Architecture

## 1. Provider-Agnostic AI Sales Assistant

- Supports OpenAI-compatible inference endpoints (`AI_PROVIDER=openai-compatible`) with strict timeout (`AI_TIMEOUT_MS`) and automatic fallback to `deterministic-mock`.
- Clearly distinguishes **Verified CRM Facts** from **Generated Suggestions** and cites authorized source IDs.
- Controlled by `FeatureFlag(key='ai_enabled')` (Admin Kill Switch) and `PromptVersion` (supports immediate rollback).

## 2. Tenant-Aware Persistent RAG

- Documents are chunked, deduplicated by `SHA-256`, embedded into 384-d vectors (`deterministic-v1-384`), and persisted in PostgreSQL `KnowledgeChunk`.
- Retrieval enforces `organizationId`, `revokedAt IS NULL`, `allowedRoles`, and `accessScope`/`teamId`, then revalidates authorization and filters out prompt-injection payloads before returning citations.

## 3. Bounded Stateful Sales Follow-Up Agent

```mermaid
flowchart LR
  Init["VALIDATE_AUTH"] --> Retrieve["RETRIEVE_CONTEXT (Read Tools)"]
  Retrieve --> Analyze["ANALYZE_ACTIVITY"]
  Analyze --> Propose["PROPOSE_STEPS"]
  Propose --> Draft["DRAFT_ACTION (propose_followup_task)"]
  Draft --> Wait["AWAIT_APPROVAL (Human Gate)"]
  Wait -->|"Approved"| Exec["REVALIDATE_AND_EXECUTE (Idempotent)"]
  Wait -->|"Rejected"| Cancel["CANCELLED"]
  Exec --> Done["COMPLETED"]
```

- Every state transition writes an `AgentCheckpoint` row in PostgreSQL.
- Hard budgets (`maxSteps=10`, `maxToolCalls=6`, `tokenBudget=8000`) prevent runaway execution.
- Consequential writes are blocked until a human approves `AgentApproval`, and duplicate approvals return `HTTP 409`.

## 4. Controlled MCP Server (`apps/api/src/mcp/`)

Exposes 6 schema-validated tools via HTTP JSON-RPC (`POST /api/v1/mcp`) and stdio (`src/mcp/stdio.ts`):
- **Read-only**: `search_authorized_contacts`, `get_opportunity_summary`, `list_pending_followups`, `get_pipeline_forecast`
- **Proposal**: `propose_followup_task`
- **Approval-gated write**: `create_approved_followup_task`
