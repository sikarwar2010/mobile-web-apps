# Production security stabilization

This document records the 31 December 2026 repository work for the RingerLabs GIS survey stack. It contains no live secrets.

**Production is not declared recovered or fully secure.** Repository fixes, local builds, container smoke, and public probes were run from this workspace. No Dokploy redeploy, Hostinger SSH session, Traefik log extraction, or live login/survey walkthrough was performed in this cycle.

Observed public endpoints on 31 December 2026 evening, from this workspace:

| Endpoint                                  | Result                                          |
| ----------------------------------------- | ----------------------------------------------- |
| `https://survey.ringerlabs.com/healthz`   | HTTP 200, `{"status":"ok","service":"web",...}` |
| `https://api.survey.ringerlabs.com/live`  | Traefik `404 page not found`                    |
| `https://api.survey.ringerlabs.com/ready` | Traefik `404 page not found`                    |

The API TLS certificate is untrusted from this machine (`SEC_E_UNTRUSTED_ROOT`). The HTTP status above was recorded with certificate verification disabled only for that probe. A Traefik 404 on the API host is still consistent with an API container that never becomes healthy. See [production deployment stabilization](production-deployment-stabilization.md).

## 1. Confirmed root causes

### Server Reference ID `Received "x"`

Installed Next.js `16.5.3` accepts a Server Reference ID only when `id.length === 42` (`apps/web/node_modules/next/dist/shared/lib/server-reference-info.js`). The production log line:

`The Server Reference ID did not match the expected format. Received "x".`

is the patched-framework response to a malformed `Next-Action` header. Next.js documents scanners and version skew as causes. This is not evidence of compromise.

Local production-web reproduction against Next.js 16.5.3:

| Request                                                             | Result                                                                               |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `POST /sign-in` with `Next-Action: x` and a scanner-like User-Agent | HTTP 400 `Invalid Server Action request.` The web process stayed up.                 |
| `POST /sign-in` with a 42-character unknown ID                      | HTTP 409 `Server Action unavailable.` Framework log: `Failed to find Server Action`. |
| `GET /sign-in` with no `Next-Action`                                | HTTP 200                                                                             |
| `GET /healthz` after those probes                                   | HTTP 200                                                                             |

The same 400 / 409 / 200 results were reproduced against the built web image. The application tree has no `"use server"` Server Actions. Browser mutations go to the Nest API.

Classify the production `"x"` line as malformed scanner traffic unless later operator logs show a 42-character ID or a browser asset mismatch. The framework warning is left enabled.

### Next.js security floor

The previous pin was Next.js `16.4.5`, which is inside the affected `>=16.0.0 <=16.5.1` range for the December 2026 advisory. The web app is now on `16.5.3`.

### Clerk production boot

Compose fail-closes missing Clerk interpolation for `CLERK_SECRET_KEY`, publishable keys, and `CLERK_AUTHORIZED_PARTIES`. `CLERK_WEBHOOK_SIGNING_SECRET` is optional: production starts without it, and `POST /webhooks/clerk` still rejects unsigned traffic. Nest `validateEnv` requires the production Clerk keys together. Containers skip leftover `.env.production` / `.env.local` when `SKIP_ENV_FILES=1`.

### API public 404

This cycle did not inspect the VPS. The API host still returns Traefik 404. Do not treat the web `/healthz` 200 as proof that the API, worker, or Clerk login path is healthy.

## 2. Files modified

- `apps/web/package.json`, `packages/eslint-config/package.json`, `pnpm-lock.yaml` — Next.js / `@next/env` / ESLint plugin `16.5.3`
- `.cursor/rules/03-nextjs.mdc` — Next.js 16.5
- `apps/web/lib/server-action-id.ts`, `apps/web/lib/server-action-id.test.mjs`, `apps/web/types/next-server-reference.d.ts` — installed Next.js ID helper
- `apps/web/proxy.ts` — reject malformed `Next-Action` with HTTP 400 and a sanitized log line
- `apps/web/next.config.ts` — `deploymentId`, production `private, no-store` for dynamic HTML, skip leftover env files when `SKIP_ENV_FILES=1`
- `apps/web/app/healthz/route.ts`, `apps/web/app/api/maps-health/route.ts` — `HEAD` handlers; healthz may report `deploymentId`
- `apps/web/hooks/use-unsaved-changes-warning.ts`, survey create page, QC rental editor — `beforeunload` for client-only edits
- `apps/web/Dockerfile`, `scripts/docker/compute-web-deployment-id.mjs` — bake `NEXT_DEPLOYMENT_ID`; optional BuildKit encryption-key secret
- `apps/api/Dockerfile`, `apps/worker/Dockerfile`, API/worker `env-files.ts` — `SKIP_ENV_FILES=1`
- `apps/api/src/config/env.validation.ts` and spec — production Clerk keys required together
- `apps/api/docker-entrypoint.sh` — production webhook-secret presence `SET`/`EMPTY`/`UNSET`
- `docker-compose.dokploy.yml` — Traefik size/rate/header labels, `SKIP_ENV_FILES`, `stop_grace_period`
- `deploy/env/dokploy.compose.env.example` — optional `NEXT_DEPLOYMENT_ID`; BuildKit secret instruction
- `.github/workflows/ci.yml`, webhook / env / ops tests, `.gitleaks.toml`, `scripts/ops/scan-secrets.mjs`
- this document

Nest mutation controllers were audited. Global guards remain Clerk JWT, permissions, tenant geography, and throttling. Uploads stay at 100 MB Excel and 5 MB photos. `POST /users/sync` stays authenticated self-profile sync. No survey, QC, or import flow was rewritten. Server Actions were not disabled.

## 3. Dependency security updates

- `next` and `@next/env`: `16.4.5` → `16.5.3`
- `@next/eslint-plugin-next`: `^16.5.3`
- Web React stays `19.2.4`. Mobile stays Expo SDK 57 / React `19.2.3`.
- `@clerk/nextjs@7.6.1` peer range accepts Next `^16.1.0-0`. Clerk was not upgraded.
- `pnpm verify:audit` passed with the documented Prisma/Expo transitive highs: `deepmerge-ts`, `decode-uri-component`.

## 4. Server Action security changes

- Keep the Next.js action endpoint enabled.
- `proxy.ts` rejects a present `Next-Action` value that fails the installed Next.js format check, before Clerk session work.
- Logs include path and header length only. Cookies and tokens are not logged.
- A correctly formatted unknown ID still reaches Next.js and returns 409.
- Clerk middleware remains session context. Authorization stays in the dashboard layout and Nest guards.

## 5. Docker configuration changes

- Web image computes `NEXT_DEPLOYMENT_ID` from a content hash of web/ui/validation/lockfile inputs, unless a sanitized override is supplied. All replicas of one image share that ID.
- Standalone copy still includes `public` and `.next/static`. The builder deletes leftover `.next` output before the production build. The Next cache mount is compiler cache only.
- Optional `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` is a BuildKit secret `next_server_actions_encryption_key`, `required=false`. It is never a `NEXT_PUBLIC_*` value and is never a logged build-arg. A single Compose `web` replica does not need this key to explain `Received "x"`.
- API, worker, migrate, and web set `SKIP_ENV_FILES=1` so leftover `.env.production` cannot override Dokploy.
- Traefik labels on `docker-compose.dokploy.yml` only:
  - HTTPS/`websecure`/Let’s Encrypt and `/metrics` exclusion stay in place.
  - HTTP routers redirect to HTTPS.
  - HSTS and the existing security headers are set at Traefik.
  - API request body limit is 110 MiB so 100 MB Excel imports plus overhead still pass. The smaller web limit is not applied to the API.
  - Repeated malformed web `Next-Action` probes (header length 1–41) are rate-limited. Surveyor traffic, uploads, mobile sync, and Clerk callbacks are not given a tight global limit.
- `stop_grace_period` is 30s on API and web, 40s on worker. Named volumes are unchanged. Swarm-only keys were not added.

## 6. Required Dokploy environment variables

Paste `deploy/env/dokploy.compose.env.example`. Required names are unchanged from the previous stabilization, and production now also fail-closes without:

- `CLERK_AUTHORIZED_PARTIES=https://survey.ringerlabs.com`

`CLERK_WEBHOOK_SIGNING_SECRET` is optional.

`CLERK_PUBLISHABLE_KEY` and `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` must be the same `pk_live_` value from the production Clerk instance whose Frontend API is `https://clerk.survey.ringerlabs.com`. The Expo production publishable key must match.

Optional:

- `NEXT_DEPLOYMENT_ID` — leave unset to hash the web build inputs
- BuildKit secret `next_server_actions_encryption_key` — only if multiple independently built web replicas must share a Server Actions key

Do not set in-compose `DATABASE_URL`, `DIRECT_URL`, or `REDIS_URL`. Do not keep a leftover `.env.production` as a competing source.

Preflight:

```bash
node ./scripts/ops/validate-dokploy-env.mjs --env-file .env
node ./scripts/ops/validate-dokploy-env.mjs --env-file .env --report-presence
```

## 7. Regression test results

Local results on 31 December 2026:

- `pnpm lint` passed
- `pnpm typecheck` passed
- `pnpm test` passed (API: 98 suites, 585 tests; web: 24 tests; ops: 19 tests)
- `pnpm --filter api test:e2e` passed (2 suites, 43 tests), including unauthorized survey mutations
- Web unit tests cover the installed Next.js helper rejecting `x` and accepting a 42-character ID
- Clerk webhook unit tests accept a valid Standard Webhooks signature and reject an invalid signature
- Production `validateEnv` reports missing `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `CLERK_AUTHORIZED_PARTIES`, and `CLERK_WEBHOOK_SIGNING_SECRET` in one error
- Dokploy preflight reports a missing webhook secret together with other missing Clerk keys
- `pnpm verify:secrets` passed (1127 files)
- `pnpm verify:audit` passed with the documented Prisma/Expo highs

GitHub Actions results are pending a push of this commit. CI now also checks container `healthz` `deploymentId`, malformed `Next-Action: x` → 400, a normal `/sign-in` request, invalid webhook → 400, and valid webhook → 200/201.

## 8. Production build results

- `pnpm build` passed, including Next.js 16.5.3 web production build
- `docker compose -f docker-compose.yml config` passed
- `docker compose -f docker-compose.dokploy.yml config` passed with CI-only fakes
- API, web, and worker images built
- Local container smoke: API `/live` 200, web `/healthz` 200 with `deploymentId`, worker `/live` 200
- Container `POST /sign-in` with `Next-Action: x` returned 400; the web container stayed healthy
- Container valid Clerk webhook returned 201; invalid signature returned 400
- API image start without `CLERK_WEBHOOK_SIGNING_SECRET` exited 1 and printed `UNSET` only

That webhook-secret boot requirement was later removed. Current repository behavior starts production without `CLERK_WEBHOOK_SIGNING_SECRET`. Unsigned `POST /webhooks/clerk` still returns 400. See [Clerk authentication architecture](clerk-authentication-architecture.md).

## 9. Health-check results

Public probes after the repository work, before any redeploy:

- Web `/healthz`: HTTP 200
- API `/live`: Traefik 404
- API `/ready`: Traefik 404

These results do not replace Dokploy container inspection. Do not declare the API recovered while `/live` is still 404.

## 10. Remaining manual server configuration

Hostinger / Dokploy operator work, not done in this cycle:

1. Repair Dokploy Environment from the example. Set matching `pk_live_` publishable keys and `CLERK_AUTHORIZED_PARTIES`. A webhook signing secret is optional. Turn **Create .env file** on. Remove leftover `.env.production`.
2. Run the preflight script, including `--report-presence`. Confirm webhook secret presence as `SET`/`EMPTY`/`UNSET` only.
3. Inspect Traefik and container logs for the API 404. Confirm Traefik access-log redaction and that the Traefik dashboard is not publicly exposed.
4. Confirm host Traefik provides the `web` and `websecure` entrypoints used by the new HTTP redirect routers.
5. Take a backup and copy it off the server.
6. Redeploy so images rebuild. Recreate containers if an Environment-only change does not.
7. After redeploy, verify web login, mobile login, survey create/edit/submit, QC approval, Excel import, notifications, image upload, and offline sync.
8. Keep Expo owner `sikarwar2010`, project `53453590-e236-449b-bb48-4a79c575ed2d`, package `com.ringerlabs.surveymobile`, scheme `surveyapp`.

Never run `docker compose down -v` or `docker volume prune` on the server.

## 11. Deployment and rollback instructions

Deploy: rebuild and redeploy the Compose app in Dokploy from this Git commit after Environment repair and backup. Confirm migrate and minio-init exit 0, then API `/live`, worker `/live`, web `/healthz` (includes `deploymentId` after this image is live), Traefik HTTPS, and Clerk sign-in.

Application rollback: redeploy the previous Git commit in Dokploy. Swarm `update_config` is not the Dokploy rollback path.

Data rollback: restore the backup. Migrations are not reversed automatically.

If Traefik rejects the new labels, roll back the Compose file with the previous Git commit. Do not delete named volumes `survey_pg_data_prod`, `survey_redis_data_prod`, or `survey_minio_data_prod`.
