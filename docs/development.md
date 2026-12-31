# Development

## Commands

Run these from the repository root. They work in PowerShell, macOS and Linux shells.

| Task                                    | Command                                                 |
| --------------------------------------- | ------------------------------------------------------- |
| Local services (Postgres, Redis, MinIO) | `docker compose up -d`                                  |
| Everything: web, API, worker, Metro     | `pnpm dev`                                              |
| Web only                                | `pnpm exec turbo run dev --filter=web`                  |
| API only                                | `pnpm exec turbo run dev --filter=api`                  |
| Worker only                             | `pnpm exec turbo run dev --filter=worker`               |
| Metro only                              | `pnpm dev:mobile`                                       |
| Android development build               | `pnpm mobile:android` (unlock the emulator if it asks)  |
| Apply migrations                        | `pnpm db:deploy`                                        |
| Production builds                       | `pnpm build`                                            |
| Run the production builds               | `pnpm start:api`, `pnpm start:web`, `pnpm start:worker` |

Going through `turbo` generates the Prisma client and builds the shared packages before the app starts.

## Environment files

The API, worker, web app and database scripts read env files from the repository root. For local work use `.env.development`; `.env.local` overrides it. No env file with real values belongs in Git. Templates, EAS, Dokploy, and rotation are documented in [environment secrets](environment-secrets.md).

| Template                                  | Copy to                            |
| ----------------------------------------- | ---------------------------------- |
| `.env.example`                            | `.env.development`                 |
| `deploy/env/mobile.env.example`           | `apps/mobile/.env`                 |
| `deploy/env/dokploy.compose.env.example`  | the Dokploy Environment screen     |
| `deploy/env/{api,web,worker}.env.example` | per-service files for Docker Swarm |

Variables starting with `NEXT_PUBLIC_` and `EXPO_PUBLIC_` are compiled into the browser bundle or the phone app. Never put a secret in one.

The API and worker need `DATABASE_URL`, `REDIS_URL`, the storage settings and `CORS_ORIGIN` (API). Sign-in needs the Clerk keys. These integrations are optional, and the services start without them:

| Integration | Variables                                                      | When unset                                                    |
| ----------- | -------------------------------------------------------------- | ------------------------------------------------------------- |
| Etah portal | `PORTAL_CLERK_SECRET_KEY`, `PORTAL_CLERK_AUTHORIZED_PARTIES`   | Portal sessions get 401. The API logs a warning in production |
| Google Maps | `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`, `EXPO_PUBLIC_GOOGLE_MAPS_*` | No map preview                                                |

Other optional settings:

| Variable              | Default   | Purpose                                                                                                        |
| --------------------- | --------- | -------------------------------------------------------------------------------------------------------------- |
| `EXPORT_MAX_ROWS`     | 500000    | Row limit for streamed exports                                                                                 |
| `CLERK_CLOCK_SKEW_MS` | 30000     | Accepted clock difference when checking session tokens                                                         |
| `WEB_INTERNAL_URL`    | `APP_URL` | Origin the worker opens for PDFs. It must be in `CORS_ORIGIN`, because the page calls the API from the browser |
| `ALLOW_DEV_AUTH`      | off       | Local scripts only. Ignored in production                                                                      |

## Database

The schema is `packages/database/prisma/schema.prisma`. Apply `20261230170000_survey_rental_occupancy` before using rental occupancy. Existing surveys default to `NOT_RECORDED`. Apply `20261230180000_restore_sql_only_search_and_audit` and `20270101003000_restore_sql_only_search_and_audit` so trigram search indexes and `survey_audits."createdAt"` remain after the earlier accidental drop migrations. Historical ETL tables (`MigrationState`, `MigrationJob`, `MigrationLog`, `FailedImport`, `AuditEtlCursor`, `AuditEtlDlq`) stay in place; the live Convex ETL Sync pipeline is retired.

Excel Import lives at `/surveys/import`. The previous `/import` path redirects there after sign-in.

```bash
pnpm db:generate     # generate the client after a schema change or a fresh clone
pnpm db:deploy       # apply committed migrations
pnpm db:migrate      # create a migration from a schema change (development database only)
pnpm db:seed         # catalogs, roles, permissions; SEED_DEMO=true adds sample users and surveys
```

A URL set in the shell wins, then `packages/database/.env`, then the root env files. `DIRECT_URL` is preferred for migrations when `DATABASE_URL` points at a pooler.

`pnpm verify:migrations` fails if a committed migration drops those SQL-only objects.

**Read the SQL that `pnpm db:migrate` writes before you commit it.** Some objects exist only in migration SQL because the Prisma schema cannot describe them, so Prisma proposes to drop them:

- the partial unique indexes on active surveys and wards (`*_active_key`)
- the trigram search indexes (`*_trgm_idx`)
- `survey_audits."createdAt"`

Delete those `DROP` lines from the new migration. Never edit a migration that has been applied anywhere, and never run `prisma migrate reset` against shared data.

To rehearse an upgrade, restore a backup into a throwaway database and run `DATABASE_URL=<that database> pnpm db:deploy`.

## Tests

| Command                      | Covers                                                                            | Needs           |
| ---------------------------- | --------------------------------------------------------------------------------- | --------------- |
| `pnpm test`                  | every unit suite in the workspace                                                 | –               |
| `pnpm --filter api test:e2e` | the real API: sign-in, roles, areas, photo uploads                                | Postgres, Redis |
| `pnpm --filter mobile test`  | mobile logic. New files must be added to the script in `apps/mobile/package.json` | –               |

Run the e2e suite against a migrated scratch database. It writes test rows and does not remove them.

## Mobile

```bash
pnpm dev:mobile        # Metro only
pnpm mobile:android    # boot/unlock the emulator, verify or install the development client, open the app
pnpm mobile:ios        # macOS only
```

An Android emulator reaches the API at `http://10.0.2.2:4000`, a phone at your computer's LAN address. Add Expo packages with `pnpm --filter mobile exec expo install <name>` so the version matches the SDK. Everything else is in the [mobile README](../apps/mobile/README.md).

## Dependencies

- `pnpm audit` lists known vulnerabilities. Security floors for packages we do not depend on directly are in `overrides` in `pnpm-workspace.yaml`, each with a reason.
- To change the pnpm version, update `packageManager` in `package.json`, `PNPM_VERSION` in both workflows and the three Dockerfiles, and the version check in `ci.yml`.
