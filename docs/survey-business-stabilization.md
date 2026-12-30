# Survey business logic and production stabilization

This report covers the `feat/survey-business-stabilization` work. It does not claim the application is production-ready. Live Clerk sign-in, native device testing, and production deploy were not completed from this machine.

## Root cause

### Owner name

`apps/api/src/survey-registry/survey-registry.repository.ts` mapped `ownerName` from `respondentName`. The respondent is the person who answered the survey and may be a spouse, child, tenant, caretaker, or another person. Survey View already used a co-owner rule. The two surfaces disagreed, so Registry showed the respondent as the legal owner.

The shared rule is now in `@workspace/validation` (`resolvePrimaryOwnerName` / `formatPrimaryOwnerName`):

1. Use valid co-owners ordered by `ownerIndex`.
2. Fall back to the respondent only when `relationshipWithOwner` is Self or Owner.
3. Otherwise display `Not recorded`.
4. Never substitute the surveyor or a tenant.

### Legacy ETL

The live Convex-to-PostgreSQL ETL Sync pipeline had its own UI, API module, packages, jobs, secrets, and scripts. Excel Import, image ingestion, geography, survey records, and audit history did not depend on keeping that live pipeline. Historical Prisma tables (`MigrationState`, `MigrationJob`, `MigrationLog`, `FailedImport`, `AuditEtlCursor`, `AuditEtlDlq`) stay in the database. Applied migrations were not rewritten.

### Owner-search indexes

Migration `20261228053457_apps_migration` on `main` dropped SQL-only trigram indexes and `survey_audits."createdAt"`. That migration was left unchanged. Forward migration `20261230180000_restore_sql_only_search_and_audit` restores those objects.

## What changed

### Requirement 1 — ETL retirement

Removed the Administration ETL Sync menu, `/admin/etl`, ETL API module, ETL jobs, `@workspace/etl-core`, `@workspace/audit-etl`, `etl:manage`, and ETL CLI scripts. Image object-key helper used by the worker was kept as `apps/worker/src/images/migrated-upload-object-key.ts`. Operational Convex image/ward scripts that are not the live sync console were left in place.

Controlled shutdown: stop any running ETL workers, remove `/etl` clients, deploy this revision. Do not drop historical migration tables without a separate archival plan.

### Requirement 2 — Excel Import

Excel Import moved to Field Surveys at `/surveys/import`. `/import` redirects there. Import still uses `survey:create`, geographic tenant checks, preview, duplicate detection, rejected-row reports, confirmation, BullMQ processing, and QC-approved protection. Optional occupancy/rental columns are accepted; legacy workbooks without those columns remain valid. Imported `APPROVED` rows are remapped into the existing submit/QC path.

### Requirement 3 — Owner name

Registry, QC, survey view, demand notices, portal responses, Excel exports, and mobile list labels use the shared owner rule. Owner search matches co-owner names; respondent search stays distinct.

### Requirement 4 — Rental occupancy

Nullable `surveys.occupancyStatus` defaults to `NOT_RECORDED`. `survey_rentals` is one-to-many. Tenant writes inherit parent-survey edit rules. QC-approved surveys reject rental changes. Tenant mobile numbers are hidden from read-only viewers and omitted from Excel reports. Rent totals use decimal/paise arithmetic; missing rent stays null. Tax calculation is unchanged.

### Requirement 5 — CI/CD

Existing `ci.yml` and `release.yml` were extended rather than duplicated. Release waits for CI on the exact SHA. Images stay SHA/tag immutable. Optional worker health checks were added. Local compose validation was added. No production images were pushed.

## Database

Apply:

```bash
pnpm db:deploy
```

New migrations:

- `20261230170000_survey_rental_occupancy`
- `20261230180000_restore_sql_only_search_and_audit`

Rollback of application code: redeploy the previous image tag. Database rollback is a backup restore. Do not run `prisma migrate reset` against shared data. The rental migration is additive; older app versions ignore the new columns/tables.

## Verification on 30 December 2026

| Command                                       | Result                                                                                                         |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`              | Pass                                                                                                           |
| `pnpm db:generate`                            | Pass                                                                                                           |
| `pnpm verify:migrations`                      | Pass. 30 migrations                                                                                            |
| `pnpm db:deploy` on isolated Postgres `:5434` | Pass. Rental table, occupancy column, trigram indexes, and `survey_audits.createdAt` present                   |
| `pnpm lint`                                   | Pass. 12/12                                                                                                    |
| `pnpm typecheck`                              | Pass. 14/14                                                                                                    |
| `pnpm test`                                   | Pass. API 554, validation 76, excel-reports 19, web 18, mobile 238                                             |
| `pnpm --filter api test:e2e`                  | Pass. 43 tests against isolated Postgres `:5434` and Redis `:6380`                                             |
| `pnpm build`                                  | Pass. Next.js routes include `/surveys/import` and `/import`; `/admin/etl` is gone                             |
| `pnpm mobile:doctor`                          | Pass. 21/21                                                                                                    |
| `pnpm mobile:lint` / `typecheck` / `test`     | Pass                                                                                                           |
| Android / iOS `expo export`                   | Pass. Android bundle 7.3 MB; iOS bundle 7.1 MB                                                                 |
| `docker compose` local and Dokploy `config`   | Pass                                                                                                           |
| `docker build` API / web / worker             | Pass                                                                                                           |
| Disposable container smoke                    | Pass for API `/live`, web `/healthz`, worker `/live` and `/ready`. API `/ready` returned 503 with storage down |

GitHub Actions CI run [52812420294](https://github.com/sikarwar2010/mobile-web-apps/actions/runs/52812420294) passed on commit `ca798f2`.

Not verified here:

- Live Clerk sign-in and browser walkthrough. Local Next.js returned `Publishable key not valid`
- Native Android/iOS device testing
- Production deploy, ECR push, or Dokploy rollout

## Remaining administrator actions

- Require CI on `main` and create the `production` GitHub environment with reviewers
- Apply `pnpm db:deploy` in each environment before using rental occupancy
- Keep historical ETL tables until an archival plan is approved
- Do not restore `/etl` routes
