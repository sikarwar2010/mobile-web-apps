#!/usr/bin/env bash
# API runtime entrypoint: resolve DATABASE_URL, REDIS_URL, and Clerk publishable key, then exec CMD.
set -Eeuo pipefail

RESOLVE_URL_JS="${RESOLVE_URL_JS:-/app/scripts/docker/resolve-database-url.mjs}"
RESOLVE_REDIS_JS="${RESOLVE_REDIS_JS:-/app/scripts/docker/resolve-redis-url.mjs}"
RESOLVE_CLERK_JS="${RESOLVE_CLERK_JS:-/app/scripts/docker/resolve-clerk-publishable-key.mjs}"

if [ ! -f "$RESOLVE_URL_JS" ]; then
  echo "Missing URL resolver: $RESOLVE_URL_JS (rebuild the api image)" >&2
  exit 1
fi

if [ ! -f "$RESOLVE_REDIS_JS" ]; then
  echo "Missing Redis URL resolver: $RESOLVE_REDIS_JS (rebuild the api image)" >&2
  exit 1
fi

if [ ! -f "$RESOLVE_CLERK_JS" ]; then
  echo "Missing Clerk publishable-key resolver: $RESOLVE_CLERK_JS (rebuild the api image)" >&2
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

built_clerk="$(node "$RESOLVE_CLERK_JS")" || {
  echo "Failed to resolve CLERK_PUBLISHABLE_KEY from Dokploy Environment" >&2
  exit 1
}
if [ -z "$built_clerk" ]; then
  echo "Clerk publishable-key resolver returned an empty CLERK_PUBLISHABLE_KEY" >&2
  exit 1
fi

export CLERK_PUBLISHABLE_KEY="$built_clerk"
export NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY="$built_clerk"

webhook_presence="UNSET"
if [ "${CLERK_WEBHOOK_SIGNING_SECRET+x}" = "x" ]; then
  if [ -z "$(printf '%s' "$CLERK_WEBHOOK_SIGNING_SECRET" | tr -d '[:space:]')" ]; then
    webhook_presence="EMPTY"
  else
    webhook_presence="SET"
  fi
fi
echo "CLERK_WEBHOOK_SIGNING_SECRET ${webhook_presence}" >&2

if [ "${NODE_ENV:-}" = "production" ] && [ "$webhook_presence" != "SET" ]; then
  echo "CLERK_WEBHOOK_SIGNING_SECRET is required when production" >&2
  exit 1
fi

exec "$@"
