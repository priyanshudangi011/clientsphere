# Database Migration Review Policy

1. All schema changes must be authored in `packages/database/prisma/schema.prisma` and accompanied by constraint updates in `packages/database/prisma/constraints.sql`.
2. Destructive column drops or type changes require a two-phase expand/contract rollout plan and verified backup snapshot before applying to production.
3. Every new tenant-scoped table must include `organizationId`, an index prefixed by `organizationId`, and composite FK constraints where referencing parent tenant records.
4. Rollback steps must be documented in the PR description before merging.
