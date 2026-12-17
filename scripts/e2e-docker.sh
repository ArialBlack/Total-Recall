#!/usr/bin/env bash
# e2e against the production image: builds it, starts the e2e containers (docker-compose.e2e.yml:
# the app on :3002 with sign-up open and on :3004 with it closed, a pg18 + pgvector database on :7434,
# the fixture site), runs Playwright, stops them.
#   npm run test:e2e:docker [-- playwright args]       KEEP=1 leaves the containers running
set -euo pipefail
cd "$(dirname "$0")/.."

compose() { docker compose -f docker-compose.local.yml -f docker-compose.e2e.yml "$@"; }

mkdir -p .e2e-uploads
export E2E_UID E2E_GID
E2E_UID=$(id -u)
E2E_GID=$(id -g)

compose up -d --build --wait db app app-closed site
cleanup() { [ -n "${KEEP:-}" ] || compose down -v; }
trap cleanup EXIT

E2E_DOCKER=1 E2E_PG_URL=postgresql://postgres:postgres@localhost:7434 npx playwright test "$@"
