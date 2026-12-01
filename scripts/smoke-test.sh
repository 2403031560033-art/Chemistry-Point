#!/usr/bin/env bash
# CoachingOS — Automated Post-Deploy Smoke Test (`scripts/smoke-test.sh`)
#
# Verifies over HTTPS (using the single DOMAIN setting in .env.production):
#   1. /api/v1/ready returns HTTP 200
#   2. /sign-in (login page) returns HTTP 200
#   3. Security headers (X-Content-Type-Options, Referrer-Policy, X-Frame-Options, HSTS)
#      and Content-Security-Policy (including frame-src https://www.youtube-nocookie.com) are present
#   4. Staging vs Production indexing rules (X-Robots-Tag: noindex + /robots.txt in staging; no noindex in production)
#   5. /brand/logo-brown.png returns HTTP 200

set -euo pipefail

ENV_FILE="${ENV_FILE:-.env.production}"

if [[ -z "${DOMAIN:-}" && -f "${ENV_FILE}" ]]; then
  # Parse DOMAIN and APP_ENV from .env.production without executing arbitrary shell lines
  DOMAIN="$(grep -E '^DOMAIN=' "${ENV_FILE}" | tail -n 1 | cut -d'=' -f2- | tr -d '"\r ' || true)"
  if [[ -z "${APP_ENV:-}" ]]; then
    APP_ENV="$(grep -E '^APP_ENV=' "${ENV_FILE}" | tail -n 1 | cut -d'=' -f2- | tr -d '"\r ' || true)"
  fi
fi

APP_ENV="${APP_ENV:-production}"

if [[ -n "${APP_URL:-}" ]]; then
  BASE_URL="${APP_URL%/}"
elif [[ -n "${DOMAIN:-}" ]]; then
  if [[ "${DOMAIN}" =~ ^https?:// ]]; then
    BASE_URL="${DOMAIN%/}"
  else
    BASE_URL="https://${DOMAIN%/}"
  fi
else
  echo "[smoke-test] ERROR: DOMAIN (or APP_URL) is not set and could not be read from ${ENV_FILE}." >&2
  exit 1
fi

echo "[smoke-test] Running smoke test against ${BASE_URL} (APP_ENV=${APP_ENV}) ..."

check_status() {
  local label="$1"
  local url="$2"
  local expected="$3"
  local status
  status="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 "${url}")"
  if [[ "${status}" != "${expected}" ]]; then
    echo "[smoke-test] FAIL: ${label} (${url}) returned HTTP ${status}, expected ${expected}." >&2
    exit 1
  fi
  echo "[smoke-test] PASS: ${label} -> HTTP ${status}"
}

# 1. /api/v1/ready returns 200
check_status "Readiness probe (/api/v1/ready)" "${BASE_URL}/api/v1/ready" "200"

# 2. Login page (/sign-in) returns 200
check_status "Login page (/sign-in)" "${BASE_URL}/sign-in" "200"

# 3. Security headers & Content-Security-Policy on /sign-in
HEADERS="$(curl -sSI --max-time 15 "${BASE_URL}/sign-in" | tr -d '\r')"

assert_header_contains() {
  local header_name="$1"
  local expected_substr="$2"
  if ! printf '%s\n' "${HEADERS}" | grep -i -E "^${header_name}:" | grep -F -q "${expected_substr}"; then
    echo "[smoke-test] FAIL: Missing or invalid header '${header_name}' (expected to contain '${expected_substr}')." >&2
    exit 1
  fi
  echo "[smoke-test] PASS: Header ${header_name} contains '${expected_substr}'"
}

assert_header_contains "content-security-policy" "default-src 'self'"
assert_header_contains "content-security-policy" "frame-src https://www.youtube-nocookie.com"
assert_header_contains "content-security-policy" "frame-ancestors 'none'"
assert_header_contains "x-content-type-options" "nosniff"
assert_header_contains "referrer-policy" "strict-origin-when-cross-origin"
assert_header_contains "x-frame-options" "DENY"
assert_header_contains "strict-transport-security" "max-age="

# 4. Staging vs Production indexing headers & /robots.txt
if [[ "${APP_ENV}" == "staging" ]]; then
  assert_header_contains "x-robots-tag" "noindex"
  ROBOTS_BODY="$(curl -fsSL --max-time 15 "${BASE_URL}/robots.txt")"
  if ! printf '%s\n' "${ROBOTS_BODY}" | grep -F -q "Disallow: /"; then
    echo "[smoke-test] FAIL: /robots.txt in staging mode does not contain 'Disallow: /'." >&2
    exit 1
  fi
  echo "[smoke-test] PASS: Staging noindex header and disallow-all /robots.txt verified"
else
  if printf '%s\n' "${HEADERS}" | grep -i -E "^x-robots-tag:" | grep -i -q "noindex"; then
    echo "[smoke-test] FAIL: Production response unexpectedly sent X-Robots-Tag: noindex." >&2
    exit 1
  fi
  echo "[smoke-test] PASS: Production response has no noindex header"
fi

# 5. Institute logo image (/brand/logo-brown.png) returns 200
check_status "Institute logo (/brand/logo-brown.png)" "${BASE_URL}/brand/logo-brown.png" "200"

echo "[smoke-test] All smoke test checks PASSED for ${BASE_URL}."
