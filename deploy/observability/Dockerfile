# Monitoring images with their configuration inside. Dokploy replaces the checkout on every deploy, so files
# mounted from it would disappear from running containers.

FROM prom/prometheus:v3.17.0 AS prometheus
COPY deploy/observability/prometheus.yml /etc/prometheus/prometheus.yml
COPY deploy/observability/rules /etc/prometheus/rules
COPY --chmod=755 deploy/observability/prometheus-entrypoint.sh /prometheus-entrypoint.sh
ENTRYPOINT ["/prometheus-entrypoint.sh"]

FROM grafana/grafana:13.4.1 AS grafana
COPY deploy/observability/grafana/provisioning /etc/grafana/provisioning
COPY deploy/observability/grafana/dashboards /etc/grafana/dashboards
COPY --chmod=755 deploy/observability/grafana-entrypoint.sh /grafana-entrypoint.sh
ENTRYPOINT ["/grafana-entrypoint.sh"]
