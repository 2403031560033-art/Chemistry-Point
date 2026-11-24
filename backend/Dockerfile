# CoachingOS — Production Backend API Dockerfile
# Build from repository root: docker build -f backend/Dockerfile -t coachingos-api:latest .
FROM node:22-bookworm-slim AS builder

WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
COPY prisma ./prisma/

RUN npm ci --workspace=backend --include-workspace-root
COPY backend ./backend/
RUN npm run db:generate -w backend && npm run build -w backend

FROM node:22-bookworm-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates curl && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
COPY prisma ./prisma/

RUN npm ci --omit=dev --workspace=backend --include-workspace-root && npx prisma generate --schema=prisma/schema.prisma
COPY --from=builder /app/backend/dist ./backend/dist

USER node
EXPOSE 5000

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS http://127.0.0.1:5000/api/v1/ready || exit 1

CMD ["node", "backend/dist/server.js"]
