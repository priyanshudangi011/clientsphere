# ClientSphere Deployment & Operations Guide

## 1. Live Production Architecture (Free Tier, Singapore)

- **Frontend (`clientsphere-web`)**: `https://clientsphere-web-3ram.onrender.com` — Render Web Service (Node 22, Next.js standalone, Singapore, Free plan `$0/mo`).
- **Express API (`clientsphere-api`)**: `https://clientsphere-api-r7rj.onrender.com` — Render Web Service (Node 22, embedded BullMQ worker & distributed-lock outbox poller enabled via `ENABLE_EMBEDDED_WORKER=true`, Singapore, Free plan `$0/mo`).
- **Sales Intelligence (`clientsphere-sales-intelligence`)**: `https://clientsphere-sales-intelligence.onrender.com` — Render Web Service (Python 3.12, FastAPI/Uvicorn, Singapore, Free plan `$0/mo`).
- **PostgreSQL**: Neon Serverless PostgreSQL — independent project `clientsphere` (`shy-sunset-48472061`, Postgres 16, AWS Singapore `ap-southeast-1`, Free plan `$0/mo`, `sslmode=require`), migrated via `prisma migrate deploy` (`202612180001_init`) and idempotently seeded without overwriting existing state.
- **Redis**: Redis Cloud (`clientsphere-redis`, ID `14850814`, AWS Singapore `ap-southeast-1`, Free 30 MB Fixed plan `$0/mo`, password-authenticated).
  - *Quota Note*: Both Upstash Free Tier (1 database limit) and Render Free Key Value (1 instance limit) were already occupied by existing standalone projects, which were left completely untouched. Redis Cloud Free Tier (Singapore) was provisioned as an independent `$0/month` replacement.

## 2. Free-Tier Limitations & Security Notes

- Render Free Web Services spin down after 15 minutes of inactivity, causing ~30–50s cold starts on the first request after idle.
- Free-tier Neon and Redis Cloud connections traverse public endpoints protected by SSL/password authentication rather than paid private VPC peering. All service-to-service calls (`X-Service-Token`), user sessions (JWT + `HttpOnly`/`Secure` cookies), CORS allowlists, and RBAC checks are enforced at the application layer.
- `ENABLE_EMBEDDED_WORKER=true` runs the BullMQ worker and 5-second outbox poller cleanly inside `clientsphere-api` without requiring a paid standalone Render background worker.

## 3. Rollback Procedure

1. Roll back Render deployment to the previous healthy build from the Render Dashboard (`exs-dciom8dbedkc73eud180`).
2. For prompt regressions, execute `POST /api/v1/admin/ai/prompts/rollback` immediately without redeploying.
3. For AI provider outages or safety incidents, activate `POST /api/v1/admin/ai/kill-switch` (`enabled: false`).
4. For schema issues, restore from Neon branch/snapshot or `pg_dump` backup per `docs/BACKUP_RESTORE.md`.
