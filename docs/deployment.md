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
2. Paste `deploy/env/dokploy.compose.env.example` into **Environment** and replace every `REPLACE_ME`.
3. Route the web domain to `web:3000` and the API domain to `api:4000`. Set `WEB_HOST` and `API_HOST` if they differ from the defaults in the compose file.
4. Deploy. `migrate` runs `prisma migrate deploy`; the API and worker start only after it succeeds.

Compose refuses to start without `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `MINIO_ROOT_USER` and `MINIO_ROOT_PASSWORD`. Check the file before deploying:

```bash
node ./scripts/ops/validate-dokploy-env.mjs --env-file .env
docker compose -f docker-compose.dokploy.yml config --quiet
```

| Rule                                                                                            | Reason                                                                   |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Do not set `REDIS_URL`                                                                          | API/worker entrypoints build it from `REDIS_PASSWORD` (URL-encoded)      |
| Set `CLERK_PUBLISHABLE_KEY` to the same `pk_live_` value as `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Production API validation requires `CLERK_PUBLISHABLE_KEY`               |
| Do not set `DATABASE_URL` for the built-in Postgres                                             | The containers build it from `POSTGRES_*`; a stale copy fails with P1000 |
| Rebuild the web image after changing a `NEXT_PUBLIC_*` value                                    | The value is compiled in                                                 |
| Set `DEMAND_NOTICE_PRINT_SECRET` to its own random value                                        | Otherwise print tokens are signed with the Clerk secret key              |
| `PORTAL_CLERK_SECRET_KEY` must differ from `CLERK_SECRET_KEY`                                   | They belong to two Clerk applications                                    |

## First start on an empty database

1. Set `BOOTSTRAP_ADMIN_CLERK_USER_IDS` to your Clerk user id before the first deploy. In production this list (or `pnpm admin:promote`) is the only way to get the first administrator: signing in first does not grant it.
2. Load the catalogs once, from a machine that can reach the database: `SEED_DEMO=false DATABASE_URL=... pnpm db:seed`.
3. In Clerk, add a webhook for `user.created`, `user.updated` and `user.deleted` to `https://<api>/webhooks/clerk` and set `CLERK_WEBHOOK_SIGNING_SECRET`.
4. Sign in with the bootstrap account and check that you see the administration menu.

## Upgrades

1. Take a backup.
2. Confirm that CI passed for the commit.
3. Deploy, then check `https://<api>/ready` (database, Redis and storage must be `up`) and `https://<web>/healthz`.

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
