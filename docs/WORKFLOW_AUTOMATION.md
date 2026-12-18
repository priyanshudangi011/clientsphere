# ClientSphere Workflow Automation & Transactional Outbox

## 1. Architecture

```mermaid
flowchart LR
  Tx["CRM Mutation Transaction"] --> Outbox["OutboxEvent (PostgreSQL)"]
  Poller["Distributed-Lock Poller (Redis NX)"] --> Outbox
  Poller -->|"Evaluate Conditions & Depth"| BullMQ["BullMQ Queue (clientsphere-automation)"]
  BullMQ --> Worker["Worker / Embedded Worker"]
  Worker -->|"Consent & Auth Recheck"| Action["Task / Notification / Sandbox Email"]
```

## 2. Reliability & Loop Prevention

- **Transactional Outbox**: Domain writes and `OutboxEvent` commit atomically, preventing lost triggers.
- **Distributed Lock**: `SET clientsphere:lock:outbox-poller <workerId> PX 8000 NX` prevents duplicate dispatch across replicas.
- **Infinite Loop Protection**: Every `AutomationExecution` tracks `executionDepth`, `lineageId`, and unique `dedupKey` (`SHA-256(ruleId:aggregateId:eventType:outboxId)`). Rules stop if `executionDepth >= rule.maxDepth`.
- **Delayed Jobs & Retries**: BullMQ retries failed jobs up to 3 times with exponential backoff (`1000ms`), moving exhausted jobs to `DEAD_LETTER`.
- **Delayed Consent Recheck**: Before executing `DRAFT_SANDBOX_EMAIL` or `SCHEDULE_DELAYED_ACTION`, the worker re-verifies `ConsentRecord` (`EMAIL` != `REVOKED`).
