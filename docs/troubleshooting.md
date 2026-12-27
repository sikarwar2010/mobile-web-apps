# Troubleshooting

## Local

| Symptom                                                        | Cause and fix                                                                          |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Unsupported engine, or a frozen-lockfile error                 | Use Node 24 and run `corepack enable`, so the pnpm version in `package.json` is used   |
| `Cannot find module '…/generated/prisma/client'`               | Run `pnpm db:generate`                                                                 |
| `DATABASE_URL` is missing in a database command                | Copy `.env.example` to `.env.development`                                              |
| The API exits with "Redis is not running"                      | `docker compose up -d`, then check `REDIS_URL`                                         |
| `next build` fails to fetch a font                             | The build downloads Google Fonts. Allow `fonts.googleapis.com` and `fonts.gstatic.com` |
| `pnpm db:migrate` wants to drop `*_trgm_idx` or `*_active_key` | Expected. Remove those lines: see [Database](development.md#database)                  |
| Lint reports hundreds of formatting errors in `apps/api`       | Run `pnpm --filter api lint:fix`. The API uses its own `.prettierrc`                   |

## Sign-in

| Symptom                                                    | Cause and fix                                                                           |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| "Invalid session token"                                    | The app's publishable key and the API's secret key come from different Clerk instances  |
| "authorized party is not allowed"                          | Add the web origin to `CLERK_AUTHORIZED_PARTIES`. Phones send no party and are accepted |
| "Verify your email address before you sign in"             | An account with this email already exists. Verify the address in Clerk, then try again  |
| "Access pending"                                           | The user has no working role yet. Assign one under Administration → Users               |
| Etah portal sign-in works, then every API call returns 401 | `PORTAL_CLERK_SECRET_KEY` is missing, or equal to `CLERK_SECRET_KEY`                    |
| 403 "Access denied for the requested tenant scope"         | The district, ULB or ward in the request is outside the user's assigned areas           |

## Production

| Symptom                                              | Cause and fix                                                                                                                          |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `open Dockerfile: no such file or directory`         | The Dokploy application type is Dockerfile. Recreate it as Compose                                                                     |
| `required variable … is missing a value`             | Fill in the Dokploy Environment screen from `deploy/env/dokploy.compose.env.example`                                                   |
| `migrate` fails with P1000                           | The password differs from the one the volume was created with. Run `ALTER USER` in Postgres and remove any pasted `DATABASE_URL`       |
| `migrate` fails for another reason                   | Set `DEBUG_STARTUP=true`; it prints paths and variable names, never values                                                             |
| WRONGPASS from Redis                                 | Remove `REDIS_URL` from the environment                                                                                                |
| `/ready` returns 503 while `/live` returns 200       | The database, Redis or storage is unreachable. `/live` checks only the process                                                         |
| An export says "Choose a smaller area or date range" | That format is limited to 10,000 surveys. Filter by ward, or export Excel                                                              |
| Demand-notice PDF fails                              | `DEMAND_NOTICE_PRINT_SECRET` must match on API and worker, and `APP_URL` must be reachable from the worker and listed in `CORS_ORIGIN` |
| Install stops with exit code 228, or "no space left" | The build server's disk is full. Run `scripts/ops/dokploy-disk-diag.sh`                                                                |
