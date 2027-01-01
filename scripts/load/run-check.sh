#!/usr/bin/env bash
# Performance regression check. Starts the built API against an isolated, seeded database, sends a small realistic
# load and fails when a target in docs/performance.md is missed.
#
#   PERF_DATABASE_URL=<local database ending in _perf> REDIS_URL=redis://127.0.0.1:6379 \
#     scripts/load/run-check.sh
#
# Needs k6, a migrated database whose name ends in _perf, and `pnpm build` for the database package and the API.
# Nothing leaves this machine: Clerk and object storage are replaced by local stand-ins.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${PERF_DATABASE_URL:?}" "${REDIS_URL:?}"
WORK="${PERF_WORK_DIR:-.perf-check}"
PORT="${PERF_API_PORT:-4100}"
mkdir -p "$WORK"
WORK="$(cd "$WORK" && pwd)"
PIDS=()
trap 'kill "${PIDS[@]}" 2>/dev/null || true' EXIT

node scripts/load/seed-perf-db.mjs
node scripts/load/object-storage-stub.mjs & PIDS+=($!)

(
  cd apps/api
  export SKIP_ENV_FILES=1 NODE_ENV=production PORT HOSTNAME=127.0.0.1 PERF_TOKENS_FILE="$WORK/tokens.json"
  export DATABASE_URL="$PERF_DATABASE_URL" DIRECT_URL="$PERF_DATABASE_URL" REDIS_URL
  # The publishable key only names an address that does not exist.
  export CLERK_SECRET_KEY=sk_live_perf CLERK_PUBLISHABLE_KEY="pk_live_$(printf "clerk.perf.invalid$" | base64)"
  export CLERK_AUTHORIZED_PARTIES=https://perf.invalid CORS_ORIGIN=http://localhost:3000
  export APP_URL=http://localhost:3000 API_URL="http://127.0.0.1:$PORT" NEXT_PUBLIC_API_URL="http://127.0.0.1:$PORT"
  export METRICS_BEARER_TOKEN=perf PHOTO_ACCESS_TOKEN_SECRET=perf-photo-secret DEMAND_NOTICE_PRINT_SECRET=perf-print
  export STORAGE_PROVIDER=minio MINIO_ENDPOINT=http://127.0.0.1:6392 MINIO_ROOT_USER=perf
  export MINIO_ROOT_PASSWORD=perfperfperf MINIO_BUCKET=perf STORAGE_BUCKET=perf
  exec node --import ../../scripts/load/clerk-offline.mjs dist/main.js
) > "$WORK/api.log" 2>&1 & PIDS+=($!)

for attempt in $(seq 1 60); do
  curl -fsS -m 2 "http://127.0.0.1:$PORT/live" > /dev/null 2>&1 && break
  if [ "$attempt" -eq 60 ]; then tail -50 "$WORK/api.log" >&2; exit 1; fi
  sleep 1
done

k6 run --quiet -e ENFORCE=1 -e API_URL="http://127.0.0.1:$PORT" -e TOKENS="$WORK/tokens.json" \
  -e VUS="${VUS:-10}" -e ARRIVAL_SECONDS=10 -e WARMUP="${WARMUP:-15s}" -e STEADY="${STEADY:-60s}" \
  -e OUT="$WORK/summary.json" scripts/load/survey-workflows.js
curl -fsS -H "Authorization: Bearer perf" "http://127.0.0.1:$PORT/metrics" > "$WORK/metrics.prom"
