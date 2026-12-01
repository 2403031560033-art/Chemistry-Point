#!/usr/bin/env bash
# CoachingOS — Server Deployment Script (`./deploy.sh`)
#
# What this script does on the server:
#   1. Validates `.env.production` (ensuring `DOMAIN` and `APP_ENV` are set)
#   2. Records the current Git commit SHA (and creates a pre-deploy DB dump if Postgres is running)
#   3. Pulls the latest code (`git pull --ff-only`)
#   4. Builds the static frontend (`npm ci && npm run build -w frontend`) and Docker images
#   5. Runs `prisma migrate deploy` via the one-shot `migrate` service
#   6. Restarts/updates all services (`postgres`, `redis`, `backend`, `worker`, `caddy`)
#   7. Waits for the backend readiness probe and runs `./scripts/smoke-test.sh`
#
# ROLLBACK NOTE:
#   If a deployment or smoke test fails, roll back to the previous working commit printed by this script:
#     1. Check out the previous commit:
#          git checkout <PREV_COMMIT_SHA>
#     2. Rebuild the frontend and container images and restart the stack:
#          npm ci && npm run build -w frontend
#          docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build backend worker caddy
#     3. (Only if a database migration broke compatibility) Restore the pre-deploy backup printed in ./backups/:
#          ./scripts/restore-db.sh ./backups/<pre_deploy_backup_file>.dump
#     4. Re-run the smoke test:
#          ./scripts/smoke-test.sh

set -euo pipefail

ENV_FILE="${ENV_FILE:-.env.production}"
COMPOSE_FILE="docker-compose.prod.yml"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "[deploy] ERROR: ${ENV_FILE} not found. Copy .env.production.example to ${ENV_FILE} and fill in your secrets first." >&2
  exit 1
fi

DOMAIN="$(grep -E '^DOMAIN=' "${ENV_FILE}" | tail -n 1 | cut -d'=' -f2- | tr -d '"\r ' || true)"
APP_ENV="$(grep -E '^APP_ENV=' "${ENV_FILE}" | tail -n 1 | cut -d'=' -f2- | tr -d '"\r ' || true)"
APP_ENV="${APP_ENV:-production}"

if [[ -z "${DOMAIN}" ]]; then
  echo "[deploy] ERROR: DOMAIN is not set in ${ENV_FILE}." >&2
  exit 1
fi

PREV_COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo 'unknown')"
echo "[deploy] Starting deploy for DOMAIN=${DOMAIN} (APP_ENV=${APP_ENV})"
echo "[deploy] Current commit before pull: ${PREV_COMMIT} (save this SHA for rollback)"

# If Postgres is already running, take a pre-deploy database snapshot before pulling/migrating
if docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" ps --status running postgres 2>/dev/null | grep -q "postgres"; then
  echo "[deploy] Taking pre-deploy database backup in ./backups ..."
  bash ./scripts/backup-db.sh ./backups || echo "[deploy] Note: Pre-deploy backup skipped (database may not be initialized yet)."
fi

echo "[deploy] Step 1/5: Pulling latest code ..."
git pull --ff-only

NEW_COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo 'unknown')"
echo "[deploy] Deploying commit: ${NEW_COMMIT}"

echo "[deploy] Step 2/5: Installing dependencies and building frontend bundle ..."
npm ci
npm run build -w frontend

echo "[deploy] Step 3/5: Building Docker images ..."
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" build migrate backend worker

echo "[deploy] Step 4/5: Starting Postgres & Redis and running prisma migrate deploy ..."
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" up -d postgres redis
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" run --rm migrate

echo "[deploy] Step 5/5: Starting/restarting application services (backend, worker, caddy) ..."
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" up -d backend worker caddy

echo "[deploy] Waiting for backend container to report healthy ..."
for i in {1..30}; do
  if docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" exec -T backend curl -fsS http://127.0.0.1:5000/api/v1/ready >/dev/null 2>&1; then
    echo "[deploy] Backend container is ready."
    break
  fi
  if [[ "${i}" -eq 30 ]]; then
    echo "[deploy] ERROR: Backend container did not become ready in time." >&2
    echo "[deploy] ROLLBACK: git checkout ${PREV_COMMIT} && npm ci && npm run build -w frontend && docker compose --env-file ${ENV_FILE} -f ${COMPOSE_FILE} up -d --build" >&2
    exit 1
  fi
  sleep 2
done

echo "[deploy] Running public HTTPS smoke test against https://${DOMAIN} ..."
if ! ENV_FILE="${ENV_FILE}" DOMAIN="${DOMAIN}" APP_ENV="${APP_ENV}" bash ./scripts/smoke-test.sh; then
  echo "[deploy] ERROR: Smoke test failed after deploying ${NEW_COMMIT}." >&2
  echo "[deploy] ROLLBACK COMMANDS:" >&2
  echo "  git checkout ${PREV_COMMIT}" >&2
  echo "  npm ci && npm run build -w frontend" >&2
  echo "  docker compose --env-file ${ENV_FILE} -f ${COMPOSE_FILE} up -d --build backend worker caddy" >&2
  exit 1
fi

echo "[deploy] Deployment of ${NEW_COMMIT} to https://${DOMAIN} (APP_ENV=${APP_ENV}) succeeded."
