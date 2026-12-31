#!/usr/bin/env bash
# Worker runtime entrypoint: resolve DATABASE_URL and REDIS_URL, then exec CMD.
set -Eeuo pipefail

RESOLVE_URL_JS="${RESOLVE_URL_JS:-/app/scripts/docker/resolve-database-url.mjs}"
RESOLVE_REDIS_JS="${RESOLVE_REDIS_JS:-/app/scripts/docker/resolve-redis-url.mjs}"

if [ ! -f "$RESOLVE_URL_JS" ]; then
  echo "Missing URL resolver: $RESOLVE_URL_JS (rebuild the worker image)" >&2
  exit 1
fi

if [ ! -f "$RESOLVE_REDIS_JS" ]; then
  echo "Missing Redis URL resolver: $RESOLVE_REDIS_JS (rebuild the worker image)" >&2
  exit 1
fi

built="$(node "$RESOLVE_URL_JS")" || {
  echo "Failed to resolve DATABASE_URL from POSTGRES_* / override" >&2
  exit 1
}
if [ -z "$built" ]; then
  echo "URL resolver returned an empty DATABASE_URL" >&2
  exit 1
fi

export DATABASE_URL="$built"
export DIRECT_URL="$built"

built_redis="$(node "$RESOLVE_REDIS_JS")" || {
  echo "Failed to resolve REDIS_URL from REDIS_PASSWORD / override" >&2
  exit 1
}
if [ -z "$built_redis" ]; then
  echo "Redis URL resolver returned an empty REDIS_URL" >&2
  exit 1
fi

export REDIS_URL="$built_redis"

exec "$@"
