# Production deployment stabilization

This document records the 31 December 2026 production-stabilization work for the RingerLabs GIS survey stack on Hostinger + Dokploy Compose. It contains no live secrets.

**Production recovery is not declared.** Repository fixes and local checks can pass while the VPS still needs Dokploy Environment repair, a host Redis sysctl, a backup, and a redeploy. Live containers and public endpoints must be verified on the server before calling the deployment healthy.

Observed public endpoints at the start of this work:

| Endpoint                                  | Result at start of Clerk-injection follow-up |
| ----------------------------------------- | -------------------------------------------- |
| `https://survey.ringerlabs.com/healthz`   | HTTP 200                                     |
| `https://api.survey.ringerlabs.com/live`  | Traefik `404 page not found`                 |
| `https://api.survey.ringerlabs.com/ready` | Traefik `404 page not found`                 |

A Traefik 404 on the API host is consistent with an API container that never becomes healthy. Production recovery is still undeclared until the VPS is inspected after redeploy.

Re-checked from this workspace on 31 December 2026 evening: web `/healthz` still HTTP 200; API `/live` and `/ready` still Traefik 404. The API TLS certificate is untrusted from this machine. These public probes do not replace Dokploy container inspection.

## 1. Root cause analysis

### NestJS startup crash

Production API validation requires `CLERK_PUBLISHABLE_KEY`. The gitignored fallback `.env.production` defined `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`, but not `CLERK_PUBLISHABLE_KEY`.

`docker-compose.dokploy.yml` then injected `CLERK_PUBLISHABLE_KEY: ${CLERK_PUBLISHABLE_KEY:-}`. An empty Compose `environment` value overrides `env_file`. Nest failed closed with:

`Environment validation failed: CLERK_PUBLISHABLE_KEY is required when production.`

The unhealthy API blocked a fresh web start through `depends_on: api: service_healthy`. Auth and JWT verification were working as designed; they were not disabled.

The later nested Compose fallback (`${CLERK_PUBLISHABLE_KEY:-${NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:?…}}`) is not sufficient by itself. Production still had competing sources: Dokploy Environment, Compose interpolation, `env_file`, and an optional `.env.production`. A stale container, a missing Dokploy key, or a leftover fallback file can still deliver an empty value.

The permanent injection path is:

Dokploy Environment → Dokploy `.env` → Compose interpolation → container environment → API entrypoint Clerk resolver → Nest `validateEnv` → Clerk JWT verification.

The API entrypoint copies `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` onto `CLERK_PUBLISHABLE_KEY` only when the API name is empty, then fails closed unless both names resolve to the same `pk_live_` value. Diagnostics report `SET`/`EMPTY`/`UNSET` and key kind only. Nest `validateEnv` is unchanged and still requires `CLERK_PUBLISHABLE_KEY`.

### Redis URL encoding

Compose previously built `REDIS_URL=redis://:${REDIS_PASSWORD}@redis:6379` without URL-encoding. A password containing `@` makes `new URL()` parse the wrong host. API and worker now rebuild `REDIS_URL` in the entrypoint with `encodeURIComponent`. Existing passwords were not rotated.

The Redis `Memory overcommit must be enabled` warning is a **host kernel** setting. It must not be configured inside the Redis container.

### Domain template drift

Compose Traefik defaults and `deploy/env/dokploy.compose.env.example` previously used `admin.sdvedutech.in` / `backend.sdvedutech.in`. Production hosts are `survey.ringerlabs.com` and `api.survey.ringerlabs.com`.

### Compose Swarm warning

`deploy.update_config` applies only to Swarm rolling updates. It was removed from the Dokploy Compose file and left on `deploy/docker-stack.swarm.yml`. Compose rollback is a Dokploy redeploy of the previous Git commit, not Swarm `failure_action: rollback`.

### PostgreSQL logs

On `postgres:17-alpine`, these messages are normal first-init behaviour, not a reason to recreate the volume:

- no usable system locales
- local connections use `trust` during `initdb`
- temporary shutdown after initialization

Do not reinitialize an existing production database to silence them.

## 2. Files modified

- `apps/api/src/config/env.validation.spec.ts` — production Clerk validation tests
- `apps/api/docker-entrypoint.sh`, `apps/worker/docker-entrypoint.sh` — resolve encoded `REDIS_URL`; API also resolves the Clerk publishable key
- `apps/api/Dockerfile`, `apps/worker/Dockerfile` — vendor URL resolvers; API also vendors `resolve-clerk-publishable-key.mjs`
- `scripts/docker/resolve-redis-url.mjs` — Redis URL resolver
- `scripts/docker/resolve-clerk-publishable-key.mjs` — presence-only Clerk publishable-key resolver
- `scripts/ops/validate-dokploy-env.mjs` — fail-closed preflight plus `--report-presence`
- `scripts/docker/resolve-clerk-publishable-key.test.mjs`, `scripts/ops/validate-dokploy-env.test.mjs`, `scripts/ops/compose-clerk-interpolation.test.mjs` — injection regression tests
- `docker-compose.dokploy.yml` — Dokploy `.env` is the only default `env_file`; Clerk keys remain fail-closed
- `deploy/env/dokploy.compose.env.example` and related env examples
- `.github/workflows/ci.yml` — production-shaped env preflight and Compose config
- `.gitleaks.toml`, `scripts/ops/scan-secrets.mjs` — CI fake-key allowlists
- `docs/deployment.md`, `docs/troubleshooting.md`, this file

Nest `validateEnv` still requires `CLERK_PUBLISHABLE_KEY` in production and does **not** accept `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` as a substitute.

## 3. Required Dokploy environment variables

Paste `deploy/env/dokploy.compose.env.example` into Dokploy Environment and replace every `REPLACE_ME`. Turn **Create .env file** on. Dokploy Environment is the production source of truth. Names only:

- Infra: `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, optional `POSTGRES_USER`, `POSTGRES_DB`, `MINIO_BUCKET`, `REDIS_MAXMEMORY`
- Domains: `WEB_HOST=survey.ringerlabs.com`, `API_HOST=api.survey.ringerlabs.com`, `APP_URL=https://survey.ringerlabs.com`, `API_URL=https://api.survey.ringerlabs.com`, `NEXT_PUBLIC_API_URL=https://api.survey.ringerlabs.com`, `CORS_ORIGIN=https://survey.ringerlabs.com`
- Clerk: `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_AUTHORIZED_PARTIES=https://survey.ringerlabs.com`. `CLERK_WEBHOOK_SIGNING_SECRET` is optional.
- HMAC: `DEMAND_NOTICE_PRINT_SECRET`, `PHOTO_ACCESS_TOKEN_SECRET`, `METRICS_BEARER_TOKEN`

`CLERK_PUBLISHABLE_KEY` must equal `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and the Expo production publishable key. Use matching `pk_live_` / `sk_live_` credentials from the production Clerk instance whose Frontend API is `https://clerk.survey.ringerlabs.com`.

Do **not** set `REDIS_URL`, and do **not** set `DATABASE_URL` / `DIRECT_URL`, for the built-in Compose services.

Clerk webhook (optional): `POST https://api.survey.ringerlabs.com/webhooks/clerk`. Production starts without this secret.

## 4. Hostinger SSH commands

Redis overcommit is a host setting. Persist it and confirm after reboot:

```bash
echo 'vm.overcommit_memory = 1' | sudo tee /etc/sysctl.d/99-redis.conf
sudo sysctl --system
sysctl vm.overcommit_memory
# after reboot:
sysctl vm.overcommit_memory
```

Expected: `vm.overcommit_memory = 1`.

Do not publish Redis `6379`, Postgres `5432`, MinIO `9000`/`9001`, or worker `4001`.

Postgres audit after the stack is up (read-only):

```bash
docker compose -f docker-compose.dokploy.yml exec postgres psql -U postgres -d survey -c 'SHOW server_encoding;'
docker compose -f docker-compose.dokploy.yml exec postgres psql -U postgres -d survey -c 'SHOW lc_collate;'
docker compose -f docker-compose.dokploy.yml exec postgres cat /var/lib/postgresql/data/pg_hba.conf
```

TCP application connections must use password authentication (`scram-sha-256` or `md5`), not `trust`. Local `trust` during first init is not the runtime network rule.

Preflight on the Dokploy host, from the Compose project directory:

```bash
node ./scripts/ops/validate-dokploy-env.mjs --env-file .env
node ./scripts/ops/validate-dokploy-env.mjs --env-file .env --report-presence
docker compose -f docker-compose.dokploy.yml config --quiet
```

Presence-only container check (never prints secret values):

```bash
git rev-parse HEAD
git log -1 --oneline
docker compose -f docker-compose.dokploy.yml ps -a
docker compose -f docker-compose.dokploy.yml images
docker inspect --format '{{.Name}} {{.Image}} {{.State.Status}} {{.State.Health.Status}}' $(docker compose -f docker-compose.dokploy.yml ps -aq)
docker compose -f docker-compose.dokploy.yml exec api node --input-type=module -e 'import fs from "node:fs"; const env=Object.fromEntries(fs.readFileSync("/proc/1/environ","utf8").split("\0").filter(Boolean).map(line=>{const i=line.indexOf("="); return [line.slice(0,i), line.slice(i+1)]})); for (const k of ["CLERK_PUBLISHABLE_KEY","NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY","CLERK_SECRET_KEY"]) { const v=env[k]; if (v===undefined) console.log(k+" UNSET"); else if (String(v).trim()==="") console.log(k+" EMPTY"); else console.log(k+" SET len="+String(v).length); }'
docker compose -f docker-compose.dokploy.yml logs --tail=200 api
```

`docker compose exec` shows the create-time container environment. `/proc/1/environ` is the Node process environment after the Clerk resolver. Print names and presence only.

## 5. Database migration verification

Prisma 7 remains on `packages/database/prisma/schema.prisma` + `packages/database/prisma.config.ts`. Production migrate is the Compose `migrate` service:

```bash
docker compose -f docker-compose.dokploy.yml ps -a migrate
docker compose -f docker-compose.dokploy.yml logs migrate
```

The migrate container must exit `0`. Never run `prisma migrate reset` in production. Catalog seed stays a one-time manual step.

## 6. Docker Compose validation

Local / CI:

```bash
docker compose -f docker-compose.yml config
docker compose -f docker-compose.dokploy.yml config
```

Dokploy Compose no longer carries Swarm `update_config`. `deploy/docker-stack.swarm.yml` still has Swarm update settings for the secondary Swarm path.

## 7. Container health checks

Startup order:

1. PostgreSQL healthy
2. Redis healthy
3. MinIO healthy
4. `minio-init` exits 0
5. `migrate` exits 0
6. API `/live` healthy
7. Worker `/live` healthy
8. Web `/healthz` healthy
9. Traefik HTTPS
10. API `/ready` reports database, Redis, and storage up

Investigate crash loops from container logs. Do not hide them by raising health-check timeouts.

```bash
docker compose -f docker-compose.dokploy.yml ps
docker compose -f docker-compose.dokploy.yml logs --tail=200 api worker web migrate minio-init redis postgres minio
```

Public checks after Traefik is routing:

- `https://api.survey.ringerlabs.com/live`
- `https://api.survey.ringerlabs.com/ready`
- `https://survey.ringerlabs.com/healthz`

These live results are **not** filled in here until they are re-checked after the VPS redeploy.

## 8. CI/CD test results

GitHub Actions `ci.yml` now runs the production-shaped env preflight with CI-only fakes (`pk_live_ci`, `sk_live_ci`) and Compose config that requires the Clerk keys. Secret scanning remains Gitleaks plus `scripts/ops/scan-secrets.mjs`.

Record the actual workflow conclusion after this commit is pushed. Do not use production credentials in CI.

Local commands required by the repo after these changes: `pnpm lint`, `pnpm typecheck`, `pnpm test`.

Local results on 31 December 2026:

- `pnpm lint` passed
- `pnpm typecheck` passed
- `pnpm test` passed (API: 97 suites, 580 tests; ops Clerk regression: 16/16)
- Prisma schema validate and client generate passed
- `node ./scripts/ops/validate-dokploy-env.mjs --env-file` passed with CI-only fakes, including `--report-presence`
- Isolated `docker compose --env-file` for `docker-compose.dokploy.yml config --quiet` passed with CI-only fakes
- `pnpm verify:secrets` passed on the tracked tree (1120 files)
- API image `api-survey-api:clerk-env-check` built; missing publishable key exited 1 with `UNSET` diagnostics and no secret values
- Copy path: empty `CLERK_PUBLISHABLE_KEY` plus `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` started Nest; `/live` returned 200; `/proc/1/environ` showed both publishable names `SET` and equal
- Matching keys: Nest started; `/live` returned 200; both publishable names `SET` and equal
- Mismatched publishable names exited 1 with no secret values in logs

GitHub Actions results are pending a push of this commit.

## 9. Production deployment instructions

1. Apply the host Redis sysctl and confirm it survives reboot.
2. Repair Dokploy Environment from the example. Set both `CLERK_PUBLISHABLE_KEY` and `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` to the same `pk_live_` value. Turn **Create .env file** on. Remove in-compose `REDIS_URL` / `DATABASE_URL` / `DIRECT_URL`. Do not keep a leftover `.env.production` as a competing source.
3. Run the preflight script against the Dokploy `.env`, including `--report-presence`.
4. Take a backup (`BACKUP_ROOT=/backups scripts/backup/all.sh`) and copy it off the server.
5. Redeploy the Compose app in Dokploy so images rebuild from the updated Dockerfiles and containers are recreated. If an Environment-only change does not recreate containers, add `--force-recreate`.
6. Confirm migrate and minio-init exit 0, then API, worker, and web health.
7. Confirm Traefik certificates and Clerk sign-in on `https://survey.ringerlabs.com`.
8. Do not start an EAS production mobile build until API `/ready` is healthy. Keep Expo owner `sikarwar2010`, project `53453590-e236-449b-bb48-4a79c575ed2d`, package `com.ringerlabs.surveymobile`, scheme `surveyapp`, API `https://api.survey.ringerlabs.com`. Preserve existing Android signing credentials.

Never run `docker compose down -v` or `docker volume prune` on the server.

## 10. Server restart verification

After a controlled reboot:

```bash
sysctl vm.overcommit_memory
docker compose -f docker-compose.dokploy.yml ps
curl -fsS https://api.survey.ringerlabs.com/live
curl -fsS https://api.survey.ringerlabs.com/ready
curl -fsS https://survey.ringerlabs.com/healthz
```

`restart: unless-stopped` should bring Postgres, Redis, MinIO, API, worker, and web back without `deploy.restart_policy: on-failure`.

This restart check is pending Hostinger access.

## 11. Backup and rollback procedures

Backup: `scripts/backup/all.sh` writes Postgres, Redis, and MinIO under `$BACKUP_ROOT`. Copy the folder off the server. See [backup and recovery](backup-and-recovery.md).

Application rollback: redeploy the previous Git commit in Dokploy. Swarm `update_config` is not the Dokploy rollback path.

Data rollback: restore the backup. Migrations are not reversed automatically.

Never delete named volumes `survey_pg_data_prod`, `survey_redis_data_prod`, or `survey_minio_data_prod` to "fix" startup warnings.
