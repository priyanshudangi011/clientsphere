# ClientSphere Incident Simulation Reports

All 8 controlled incident exercises executed against isolated synthetic data (`vanguard` & `helios` test organizations).

| # | Incident Scenario | Detection Signal | Root Cause | Containment & Remediation | Recovery & Regression Test |
|---|---|---|---|---|---|
| 1 | **Duplicate Imports** | `ImportBatch.duplicateRows` spike & `idempotencyKey` replay hit | Re-uploading same marketing CSV twice | Reject duplicate emails inside `process_leads_csv`; enforce unique `(organizationId, idempotencyKey)` | Second upload returns `idempotentReplay: true` without creating duplicate leads (`api.int.test.ts`). |
| 2 | **Incorrect Lead Assignment** | `AuditLog` (`LEAD_ASSIGNED`) & user notification mismatch | Bulk round-robin assigned enterprise lead to wrong team | Reassign via `POST /leads/:id/assign` with team validation & audit trail | Automated integration test verifies ownership + notification update. |
| 3 | **Failed Automation** | `AutomationStep.status = DEAD_LETTER` & `automationFailedTotal` metric | Transient downstream failure or revoked contact consent | Bounded 3x exponential backoff retries; consent recheck cancels unsafe steps | Outbox depth cap (`executionDepth >= maxDepth`) verified in `api.int.test.ts`. |
| 4 | **Inaccurate Forecasting** | Mixed-currency sum anomaly check | Combining USD and EUR deal amounts without FX rate | FastAPI `compute_sales_intelligence` groups strictly by currency (`forecast_by_currency`) | `test_fastapi_currency_safe_forecast` asserts separate USD & EUR totals. |
| 5 | **Slow Reporting** | `httpLatencyMaxMs` alert & FastAPI timeout (`asyncio.wait_for`) | Unbounded query or slow analytics worker | Bounded `asyncio.Semaphore(16)` + 8s proxy timeout + deterministic fallback | Verified fallback returns valid forecast even when FastAPI is unavailable. |
| 6 | **AI Provider Outage** | `aiFallbacksTotal` metric increment & `FALLBACK_SUCCESS` log | Upstream OpenAI-compatible timeout or 5xx | Automatic catch & fallback to `deterministic-mock` provider | Verified AI chat remains available and labels active provider cleanly. |
| 7 | **Prompt Regression** | Golden eval failure or `AiFeedback` drop | Unvetted prompt edit weakening citation/safety rules | Immediate rollback via `POST /admin/ai/prompts/rollback` + CI golden eval gate | `run_golden_evals.mjs` enforces 100% pass threshold before merge. |
| 8 | **Repeated / Unsafe Agent Tool Calls** | `toolCallCount >= maxToolCalls` or duplicate `AgentApproval` `409` | Malicious goal or double-click approval | Prompt-injection guard + `maxToolCalls=6` budget + unique `idempotencyKey` on `AgentApproval` | `api.int.test.ts` confirms duplicate approval returns HTTP `409` and zero duplicate tasks. |
