# Prompt, Agent & MCP Tool Review Policy

1. Prompts are versioned in `PromptVersion` (`organizationId`, `promptKey`, `version`). Never mutate an active prompt in-place without incrementing `version`.
2. Every prompt or agent policy change must pass `tests/evals/run_golden_evals.mjs` (groundedness, refusal of prompt injection, cross-tenant isolation, schema validity).
3. New MCP tools must declare explicit `readOnly` vs `requiresApproval`, `allowedRoles`, and Zod/JSON Schema contracts. Arbitrary shell, SQL, or outbound URL tools are prohibited.
4. Rollback can be executed immediately via `POST /api/v1/admin/ai/prompts/rollback` or emergency `POST /api/v1/admin/ai/kill-switch`.
