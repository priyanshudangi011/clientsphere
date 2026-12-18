# ClientSphere Deployment & Operations Guide

## 1. Production Architecture (Free-Tier Compatible)

- **Frontend (`clientsphere-web`)**: Render Web Service (Node 22, Next.js standalone, Singapore region where available).
- **Express API (`clientsphere-api`)**: Render Web Service (Node 22, embedded BullMQ worker & distributed-lock outbox poller enabled via `ENABLE_EMBEDDED_WORKER=true` so background automation runs cleanly without requiring a paid separate worker instance).
- **Sales Intelligence (`clientsphere-sales-intelligence`)**: Render Web Service (Python 3.11, FastAPI/Uvicorn).
- **PostgreSQL**: Neon Serverless PostgreSQL (dedicated `clientsphere` database & credentials, SSL `sslmode=require`).
- **Redis**: Upstash TLS Redis (`rediss://...`, dedicated `clientsphere:` key prefix, BullMQ `maxRetriesPerRequest: null`).

## 2. Free-Tier Limitations & Networking Notes

- Render Free Web Services spin down after 15 minutes of inactivity, causing ~30–50s cold starts on the first request.
- Free-tier Neon/Upstash connections traverse public TLS endpoints (`sslmode=require` and `rediss://`) rather than private VPC peering (which requires paid Render/Neon plans). Access is protected by strong generated credentials, TLS encryption in transit, and service-level authentication (`X-Service-Token`, JWT, CORS allowlist).
- Upstash free tier enforces daily/monthly Redis command budgets; the outbox poller uses a 5-second interval and `ENABLE_EMBEDDED_WORKER` avoids idle duplicate worker polling loops.

## 3. Rollback Procedure

1. Roll back Render deployment to the previous healthy build from the Render Dashboard or deploy hook.
2. For prompt regressions, execute `POST /api/v1/admin/ai/prompts/rollback` immediately without redeploying.
3. For AI provider outages or safety incidents, activate `POST /api/v1/admin/ai/kill-switch` (`enabled: false`).
4. For schema issues, restore from Neon point-in-time branch or `pg_dump` backup per `docs/BACKUP_RESTORE.md`.
