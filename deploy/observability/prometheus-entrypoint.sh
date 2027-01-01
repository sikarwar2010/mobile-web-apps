#!/bin/sh
# Prometheus reads the scrape token from a file. /run/metrics is memory-backed, so the token never reaches a disk.
set -eu
if [ -z "${METRICS_BEARER_TOKEN:-}" ]; then
  echo "METRICS_BEARER_TOKEN is not set. Prometheus cannot read /metrics without it." >&2
  exit 1
fi
umask 077
printf '%s' "$METRICS_BEARER_TOKEN" > /run/metrics/bearer_token
unset METRICS_BEARER_TOKEN
exec /bin/prometheus \
  --config.file=/etc/prometheus/prometheus.yml \
  --storage.tsdb.path=/prometheus \
  --storage.tsdb.retention.time="${PROMETHEUS_RETENTION:-15d}" \
  --storage.tsdb.retention.size="${PROMETHEUS_RETENTION_SIZE:-4GB}"
