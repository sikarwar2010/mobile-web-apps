# Monitoring

Prometheus collects metrics from the API, the worker and the server. Grafana shows them in five dashboards: **API**, **Sign-in and sessions**, **Database**, **Redis, queues and photo storage**, and **Server**.

## Switch it on in Dokploy

Needs about 1.3 GB of memory and up to 4 GB of disk.

1. In the Compose application, open **Environment** and add:

   ```env
   COMPOSE_PROFILES=monitoring
   GRAFANA_ADMIN_PASSWORD=<at least 16 random characters>
   ```

   `METRICS_BEARER_TOKEN` is already required by the stack and is reused.

2. Deploy. `prometheus`, `grafana` and `node-exporter` start next to the existing services.
3. On your computer, open a tunnel to the server and leave it running:

   ```bash
   ssh -N -L 3300:127.0.0.1:3300 root@<server>
   ```

4. Open `http://localhost:3300` and sign in as `admin` with the password from step 1. The dashboards are in the folder **GIS Survey**.

To switch it off, remove `COMPOSE_PROFILES` and deploy. The collected data stays in its volume.

The Swarm file (`deploy/docker-stack.swarm.yml`) has no monitoring services.

## What is protected

- `/metrics` needs `Authorization: Bearer <METRICS_BEARER_TOKEN>`. Traefik does not route it on the public host.
- Grafana listens only on the server's own loopback address. It has no Traefik route, no anonymous access and no sign-up, and it refuses to start without a password of 16 characters.
- Prometheus has no published port at all.
- Metric labels hold route templates such as `/surveys/:id`. They never hold raw addresses, ids, tokens, names or emails.

## Reading the numbers

- `http_request_duration_seconds` is **server time**: from the first middleware to the end of the response. It includes rate-limited and refused requests. It does not include the network, TLS or Traefik.
- **End-to-end time** is what a client waits. The load tests measure it. The app reports one end-to-end figure itself: the time from session start until the profile is loaded.
- Percentiles are computed from histogram buckets, so they are estimates between two bucket limits. The true maximum is not stored. "Slowest, at most" shows the upper limit of the highest bucket used.

With several API replicas, add the buckets first and compute the percentile afterwards:

```promql
histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket[5m])))
```

Never average the P95 of two replicas. The result is not a P95 of anything.

| Figure            | Query                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------- |
| P95 per endpoint  | `histogram_quantile(0.95, sum by (method, route, le) (rate(http_request_duration_seconds_bucket[5m])))` |
| Average           | `sum(rate(http_request_duration_seconds_sum[5m])) / sum(rate(http_request_duration_seconds_count[5m]))` |
| Requests a second | `sum(rate(http_requests_total[5m]))`                                                                    |
| Server error rate | `sum(rate(http_requests_total{status=~"5.."}[5m])) / sum(rate(http_requests_total[5m]))`                |
| 429 rate          | `sum(rate(http_requests_total{status="429"}[5m])) / sum(rate(http_requests_total[5m]))`                 |

## Google sign-in

Google and Clerk talk to the app directly, so the API cannot see a failed attempt by itself. The mobile app therefore reports each result to `POST /auth/sign-in-events` with fixed words only: platform, method, result and duration. The endpoint is public and limited to 20 a minute for each address, so treat these counts as a signal and not as an audit record.

The result `not_enabled` means that a Clerk setting blocks everybody: the Google connection is off, or `surveyapp://sso-callback` is missing from the mobile redirect allowlist. It raises the alert `GoogleSignInNotEnabled`. `pnpm verify:google-signin` shows which setting it is.

`auth_client_google_sign_in_duration_seconds` is the time from the tap to a session, for successful sign-ins. It includes the time the person spends on Google's pages, so it is not a server figure. See [Google sign-in and maps](google-sign-in-and-maps.md).

The website uses Clerk's own components. Its Google results are in the Clerk Dashboard.

## Alerts

`deploy/observability/rules/alerts.yml` defines the alerts. They show under **Alerting** in Grafana, but **nobody is notified** until you add a contact point there.

## Changing it

Files in `deploy/observability` are copied into the images, so a change needs a deploy. Edit dashboards in Grafana, export the JSON and replace the file; changes made only in Grafana are not kept. `pnpm test:ops` fails when a dashboard or alert asks for a metric that no service publishes.
