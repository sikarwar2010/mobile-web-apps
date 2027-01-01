#!/bin/sh
# Without this check Grafana would start with the well-known admin/admin login.
set -eu
if [ "${#GF_SECURITY_ADMIN_PASSWORD}" -lt 16 ]; then
  echo "Set GRAFANA_ADMIN_PASSWORD (16 characters or more) in Dokploy Environment." >&2
  exit 1
fi
exec /run.sh
