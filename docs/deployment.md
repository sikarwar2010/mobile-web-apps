# Deployment

Production is one Docker Compose application in Dokploy, defined by `docker-compose.dokploy.yml`: Postgres 17, Redis 8, MinIO, a one-shot `migrate` job, API, worker and web. Traefik is the only entry point; no service publishes a host port.

## Images

Each app has its own Dockerfile. The build context is always the repository root. There is deliberately no root Dockerfile.

```bash
docker build -f apps/api/Dockerfile    -t api-survey-api:prod .
docker build -f apps/worker/Dockerfile -t api-survey-worker:prod .
docker build -f apps/web/Dockerfile    -t api-survey-web:prod \
  --build-arg NEXT_PUBLIC_API_URL=https://backend.example.com \
  --build-arg NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_live_... .
```

The build needs the npm registry, the Prisma engine host, and the Playwright CDN (worker). Web fonts are committed under `apps/web/fonts` and do not need Google Fonts. All images run as a non-root user.

## Dokploy setup

1. Create a **Compose** application and point it at `docker-compose.dokploy.yml`.
2. Paste `deploy/env/dokploy.compose.env.example` into **Environment** and replace every `REPLACE_ME`. Turn **Create .env file** on so Dokploy writes `.env` next to the compose file on every deploy.
3. Set `CLERK_PUBLISHABLE_KEY` and `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` to the same production `pk_live_` value. Dokploy Environment is the only production source of truth.
4. Route the web domain to `web:3000` and the API domain to `api:4000`. Set `WEB_HOST` and `API_HOST` if they differ from the defaults in the compose file.
5. Deploy. `migrate` runs `prisma migrate deploy`; the API and worker start only after it succeeds.

Compose refuses to start without `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, and a Clerk publishable key. Check the file before deploying:

```bash
node ./scripts/ops/validate-dokploy-env.mjs --env-file .env
node ./scripts/ops/validate-dokploy-env.mjs --env-file .env --report-presence
docker compose -f docker-compose.dokploy.yml config --quiet
```

`--report-presence` prints variable names and `SET`/`EMPTY` only. It never prints secret values.

Inspect the running stack without printing credentials:

```bash
git rev-parse HEAD
git log -1 --oneline
docker compose -f docker-compose.dokploy.yml ps -a
docker compose -f docker-compose.dokploy.yml images
docker inspect --format '{{.Name}} {{.Image}} {{.State.Status}} {{.State.Health.Status}}' $(docker compose -f docker-compose.dokploy.yml ps -aq)
docker compose -f docker-compose.dokploy.yml exec api node --input-type=module -e 'import fs from "node:fs"; const env=Object.fromEntries(fs.readFileSync("/proc/1/environ","utf8").split("\0").filter(Boolean).map(line=>{const i=line.indexOf("="); return [line.slice(0,i), line.slice(i+1)]})); for (const k of ["CLERK_PUBLISHABLE_KEY","NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY","CLERK_SECRET_KEY"]) { const v=env[k]; if (v===undefined) console.log(k+" UNSET"); else if (String(v).trim()==="") console.log(k+" EMPTY"); else console.log(k+" SET len="+String(v).length); }'
docker compose -f docker-compose.dokploy.yml logs --tail=200 api
```

`docker compose exec` reports the environment Compose injected when the container was created. The Node process environment in `/proc/1/environ` is what the API actually received after the entrypoint resolver. Print names and presence only.

| Rule                                                                                            | Reason                                                                                                                                                                                           |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Do not set `REDIS_URL`                                                                          | API/worker entrypoints build it from `REDIS_PASSWORD` (URL-encoded)                                                                                                                              |
| Set `CLERK_PUBLISHABLE_KEY` to the same `pk_live_` value as `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Production API validation requires `CLERK_PUBLISHABLE_KEY`. The API entrypoint copies the Next name only when the API name is empty, then fails closed if the keys differ or are not `pk_live_`. |
| Do not set `DATABASE_URL` for the built-in Postgres                                             | The containers build it from `POSTGRES_*`; a stale copy fails with P1000                                                                                                                         |
| Rebuild the web image after changing a `NEXT_PUBLIC_*` value                                    | The value is compiled in                                                                                                                                                                         |
| Set `DEMAND_NOTICE_PRINT_SECRET` to its own random value                                        | Otherwise print tokens are signed with the Clerk secret key                                                                                                                                      |
| `PORTAL_CLERK_SECRET_KEY` must differ from `CLERK_SECRET_KEY`                                   | They belong to two Clerk applications                                                                                                                                                            |

## First start on an empty database

1. Set `BOOTSTRAP_ADMIN_CLERK_USER_IDS` to your Clerk user id before the first deploy. In production this list (or `pnpm admin:promote`) is the only way to get the first administrator: signing in first does not grant it.
2. Load the catalogs once, from a machine that can reach the database: `SEED_DEMO=false DATABASE_URL=... pnpm db:seed`.
3. Clerk webhooks are optional. If you keep them, add `user.created`, `user.updated` and `user.deleted` to `https://<api>/webhooks/clerk` and set `CLERK_WEBHOOK_SIGNING_SECRET`. Unsigned webhook traffic is still rejected.
4. Sign in with the bootstrap account and check that you see the administration menu.

## Upgrades

1. Take a backup. Never run `docker compose down -v` or delete `survey_pg_data_prod`, `survey_redis_data_prod`, or `survey_minio_data_prod`.
2. Confirm that CI passed for the commit.
3. Repair Dokploy Environment if needed. Keep **Create .env file** on. Confirm both Clerk publishable names are present (names only).
4. On the host, run `node ./scripts/ops/validate-dokploy-env.mjs --env-file .env`.
5. Redeploy the Compose app so images rebuild and containers are recreated. If the Dokploy command does not recreate containers after an Environment-only change, add `--force-recreate`.
6. Confirm migrate and minio-init exit 0, then API `/live` and `/ready`, worker `/live`, web `/healthz`, and Postgres, Redis, and MinIO health.
7. Check `https://<api>/ready` (database, Redis and storage must be `up`) and `https://<web>/healthz`.

Postgres 16 volumes cannot be opened by Postgres 17. Check `PG_VERSION` in the volume first, and dump and restore if it says 16.

## Backups and rollback

`scripts/backup/all.sh` writes Postgres, Redis and MinIO to `$BACKUP_ROOT/<date>/<time>/` and adds a `.complete` file at the end. Copy the folder off the server. `scripts/restore/all.sh` refuses to run without `CONFIRM=yes`; practise on a throwaway target.

To roll back the apps, redeploy the previous Git commit in Dokploy. Migrations are not reversed: restore the backup if the data itself must go back.

Never run `docker compose down -v` or `docker volume prune` on the server. Both delete production data. For disk space use `scripts/ops/dokploy-safe-prune.sh`.

## GitHub Actions

- **CI** (`ci.yml`) runs on pull requests and on pushes to `main`: install, lint, types, migrations, migration guards, `pnpm audit`, all tests, Expo doctor, Android/iOS JS bundles, a fonts-offline build, three image builds, compose validation, and container `/live` `/healthz` smoke checks.
- **Release** (`release.yml`) runs on a `v*` tag or by hand. It waits for CI on that exact commit SHA to finish. Production rollout is Dokploy on the Hostinger VPS: enable auto-deploy on the Compose app so Git rebuilds `docker-compose.dokploy.yml`. The workflow never builds or pushes images, never calls a registry, and never runs migrations. After CI succeeds it can run optional health checks.

Release needs no GitHub secrets. Optional variables: `HEALTHCHECK_API_URL`, `HEALTHCHECK_WEB_URL`, `HEALTHCHECK_WORKER_URL`, and `RELEASE_GITHUB_ENVIRONMENT`. Runtime `NEXT_PUBLIC_*` and Clerk values belong in the Dokploy Environment UI. GitHub `AWS_*` and `ECR_*` secrets are unused and can be removed.

Open repository-settings items (branch protection, approval for the `production` environment) are listed in [the workflow review](ops/workflow-review.md).

`deploy/docker-stack.swarm.yml` is a secondary path for plain Docker Swarm. Swarm ignores `depends_on`, so run the migration yourself first.
