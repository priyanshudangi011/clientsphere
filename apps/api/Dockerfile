# Multi-stage Dockerfile for ClientSphere Express API & Automation Worker
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/database/package.json packages/database/
COPY apps/api/package.json apps/api/

RUN npm install --workspace=@clientsphere/shared --workspace=@clientsphere/database --workspace=@clientsphere/api --include-workspace-root

COPY packages/shared packages/shared
COPY packages/database packages/database
COPY apps/api apps/api

RUN npm --workspace=@clientsphere/shared run build \
  && npm --workspace=@clientsphere/database run generate \
  && npm --workspace=@clientsphere/database run build \
  && npm --workspace=@clientsphere/api run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

RUN addgroup -S clientsphere && adduser -S clientsphere -G clientsphere

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared ./packages/shared
COPY --from=builder /app/packages/database ./packages/database
COPY --from=builder /app/apps/api ./apps/api

USER clientsphere
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/api/v1/health || exit 1

CMD ["node", "apps/api/dist/server.js"]
