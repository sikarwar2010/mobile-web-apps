# Municipal survey platform

Property-tax survey, QC and demand-notice platform for urban local bodies (ULBs). Surveyors capture properties on a phone, QC supervisors review them on the web, and the system produces reports and printable demand notices.

| Path                     | What it is                                                               | Port | Health            |
| ------------------------ | ------------------------------------------------------------------------ | ---- | ----------------- |
| `apps/web`               | Next.js 16 admin and QC portal                                           | 3000 | `/healthz`        |
| `apps/api`               | NestJS 11 HTTP API                                                       | 4000 | `/live`, `/ready` |
| `apps/worker`            | BullMQ worker: exports, demand-notice PDF, photo copies, storage cleanup | 4001 | `/live`, `/ready` |
| `apps/mobile`            | Expo SDK 57 field app                                                    | –    | –                 |
| `packages/database`      | Prisma 7 schema, migrations, client, seed                                |      |                   |
| `packages/validation`    | Zod schemas, tax engine, shared domain rules                             |      |                   |
| `packages/excel-reports` | Excel and CSV report rendering                                           |      |                   |
| `packages/jobs`          | Queue names and job payload types                                        |      |                   |
| `packages/ui`            | Shared React components                                                  |      |                   |

## Start

Needs Node.js 24, Docker, and Corepack (`corepack enable` picks the pnpm version from `package.json`).

```bash
pnpm install
cp .env.example .env.development   # add your Clerk test keys
docker compose up -d               # Postgres, Redis, MinIO, Mailpit
pnpm db:generate
pnpm db:deploy                     # apply migrations, including rental occupancy
SEED_DEMO=true pnpm db:seed        # catalogs, roles and three sample surveys
pnpm dev                           # api, web, worker and mobile
```

On Windows PowerShell, set the seed variable first: `$env:SEED_DEMO="true"; pnpm db:seed`.

## Check your work

CI runs the same commands (`.github/workflows/ci.yml`).

```bash
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm --filter api test:e2e         # needs a migrated Postgres and Redis
pnpm build
pnpm mobile:doctor
docker compose -f docker-compose.yml config
docker compose -f docker-compose.dokploy.yml config   # needs the four required secrets set
```

Excel Import is at `/surveys/import` under Field Surveys. Optional rental occupancy is recorded on the survey after owner details. The live Convex ETL Sync pipeline is retired; historical migration tables remain.

## Documentation

- [Architecture](docs/architecture.md): how the apps fit together, access control, exports
- [Development](docs/development.md): environment variables, database migrations, tests, mobile
- [Deployment](docs/deployment.md): Docker images, Dokploy, first production start, backups, rollback
- [Troubleshooting](docs/troubleshooting.md)
- [Security hardening](docs/security-hardening.md)
- [Access-control policy](docs/access-control-policy.md)
- [Credential rotation](docs/credential-rotation.md)
- [Google sign-in and Maps](docs/google-sign-in-and-maps.md)
- [Google sign-in report](docs/google-auth-report.md)
- [Backup and recovery](docs/backup-and-recovery.md)
- [Production readiness](docs/production-readiness.md)
- [Survey business stabilization](docs/survey-business-stabilization.md)
- [Mobile app](apps/mobile/README.md): Clerk keys, Google sign-in, EAS builds

Agents and contributors: read [AGENTS.md](AGENTS.md) before changing Next.js, Turborepo or Expo configuration.
