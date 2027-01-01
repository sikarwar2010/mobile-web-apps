# Production readiness

Latest work: [stabilization report, 1 January 2027](docs/stabilization-2027-01.md). Where the two differ, the newer report applies.

This report covers the 31 December 2026 audit, notifications, localization, and production-readiness work. It contains no live secrets or survey data.

**The application is not declared production-ready.** Mandatory local repository checks passed. Store APK/AAB builds, live Clerk UI, and physical-device verification remain blocked without account access.

## Root cause

Every successful `PATCH /surveys/:id` wrote `SurveyAudit.action = "UPDATED"`. Mobile autosave (800ms debounce) was the main producer. Retries after a lost success still wrote another `UPDATED` because `serverVersion` had already advanced. History APIs returned every row ungrouped. `newValue` was only `{ serverVersion }`. Native inserts also skipped `actorDisplayName`, `actorRole`, and `details`.

Notifications were a projection of `SurveyAudit`. `GET /notifications/unread-count` counted the last 7 days, not unread items. There was no `Notification` table, `readAt`, mark-read, or mark-all.

Hindi mobile copy used **किरायेदार**. Web was English-only. Database fields remain `tenantName` / `monthlyRent` / `occupancyStatus`.

## Product decisions implemented

- `SURVEY_UPDATED` is written once when an editing session completes. Autosave remains a technical session merge.
- Web has a small EN/HI i18n layer for rental, audit, and notification labels, plus a language switcher.
- Excel import keeps English headers and accepts Hindi aliases.

## Schema and migrations

Additive migration: `packages/database/prisma/migrations/20261231120000_business_audit_and_notifications/`.

- `survey_audits`: `eventType`, `source`, `operationId`, `previousStatus`, `newStatus`. Partial unique `(surveyId, operationId)` where `operationId` is not null. Index `(eventType, changedAt)`.
- `survey_edit_sessions`: one open session per `operationId`, merged sanitized `changedFields`.
- `notifications`: `userId`, `type`, `surveyId`, `message`, `eventId`, `readAt`, `createdAt`. Unique `(userId, eventId)`. Index `(userId, readAt, createdAt)`.

Historical `survey_audits` rows are preserved. Prisma 7 datasource URL stays in `packages/database/prisma.config.ts`. `schema.prisma` has no `url`.

Local `pnpm db:deploy` applied the new migration to the development database `survey` on `localhost:5433`. `migrate reset` was not run.

## Audit architecture

Business events map onto existing statuses:

| Event                                                                                            | Source                                              |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| `SURVEY_CREATED`                                                                                 | `CREATED`                                           |
| `SURVEY_UPDATED`                                                                                 | completed edit session with a non-empty merged diff |
| `SURVEY_SUBMITTED`                                                                               | first `SUBMITTED`                                   |
| `SURVEY_RESUBMITTED`                                                                             | `SUBMITTED` after `REOPENED`                        |
| `SURVEY_REJECTED` / `SURVEY_APPROVED` / `SURVEY_REOPENED` / `SURVEY_DELETED` / `SURVEY_IMPORTED` | existing transitions and import                     |
| `QC_REVIEWED`                                                                                    | QC save and review completion                       |

Legacy action strings (`SUBMITTED`, `APPROVED`, `REJECTED`, `REOPENED`) remain for dashboard, export, and older readers. New `eventType` is stored beside them.

`PATCH` skips no-op updates, still persists fields and `serverVersion`, upserts the edit session by `operationId`, and does not insert `UPDATED`. `STATUS_IN_PROGRESS` still writes when DRAFT first moves.

`POST /surveys/:id/edit-sessions/complete` is additive and idempotent for the same `operationId`. Submit, QC save, and a later session for the same survey and actor complete open sessions. Clients send `operationId` and `source`. Actor name and role come from `AuthenticatedUser`.

History paginates when `page` or `eventType` is present. Unpaginated callers still receive an array. Consecutive legacy `UPDATED` rows group only when survey, actor, and a short time window match. Expand shows the original records. `IMPORT_UPDATED` and `RENTAL_*` stay out of the business timeline. Timestamps display in `Asia/Kolkata`.

Level 2 remains `SecurityAudit` / `ConfigAuditLog`. Level 3 remains request and worker logs.

## Notification architecture

After a committed business event, recipient rows are inserted with unique `(userId, eventId)` and `skipDuplicates`. Recipients are the survey creator/assignee, in-scope QC reviewers, and the import-job owner. Tenant isolation uses existing `buildTenantWhere`. Autosave and `SURVEY_UPDATED` do not notify.

Endpoints:

- `GET /notifications?page&limit&read=all|unread|read`
- `GET /notifications/unread-count`
- `PATCH /notifications/:id/read`
- `POST /notifications/read-all` with a server timestamp watermark

Mark-all updates only the authenticated user’s rows, is idempotent, and never deletes notifications. Concurrent items created after the watermark stay unread.

Web uses unread-count for the badge and supports mark-all, per-item read, filters, pagination, and retry. Mobile inbox supports the same, plus an unread badge.

## Localization

Required copy is in the mobile Hindi dictionary and `apps/web/lib/i18n`:

- Tenant / Renter / किराएदार
- Tenant Name / किराएदार का नाम
- Monthly Rent / मासिक किराया
- Rented Property / किराए पर दी गई संपत्ति
- Rental Details / किराए का विवरण

Rental stays optional. Tenant name is required only when a rental row is provided. Monthly rent stays optional. Occupancy storage values remain English. Excel keeps `Tenant Name` / `Monthly Rent` and accepts `किराएदार का नाम` / `मासिक किराया`. Database columns were not renamed. Tax calculation was not changed.

## Environment matrix

Templates use existing names and placeholders only. Secrets stay out of `EXPO_PUBLIC_*` / `NEXT_PUBLIC_*`.

| File                                     | Names filled or confirmed                   |
| ---------------------------------------- | ------------------------------------------- |
| `.env.example`                           | `CLERK_PUBLISHABLE_KEY`, `WEB_INTERNAL_URL` |
| `deploy/env/dokploy.compose.env.example` | `CLERK_PUBLISHABLE_KEY`, `WEB_INTERNAL_URL` |
| `deploy/env/worker.env.example`          | `WEB_INTERNAL_URL`                          |
| `deploy/env/api.env.example`             | `CLERK_PUBLISHABLE_KEY`                     |
| `deploy/env/web.env.example`             | `CLERK_PUBLISHABLE_KEY`                     |

## CI/CD and Expo identity

EAS identity remains owner `sikarwar2010`, slug `mobile`, project `53453590-e236-449b-bb48-4a79c575ed2d`, package/bundle `com.ringerlabs.surveymobile`, scheme `surveyapp`. `apps/mobile/eas.json` pins CLI `28.5.0`. `verify-eas-project.mjs` asserts the scheme.

`.github/workflows/eas-production.yml` is dispatch-only, requires `EXPO_TOKEN`, runs remote EAS verify, and waits with `eas build --wait`. It does not auto-deploy. Preview still uses `--no-wait`. Existing CI and `eas:verify` are unchanged.

## Infrastructure

Existing Compose files keep named volumes for Postgres, Redis, and MinIO; health checks; and `restart: unless-stopped` for long-running services. No new services were added. Docker and deployment files were not modified.

## Command results

Commands ran on 31 December 2026 against the working tree on `main` (`ebd1b092beb7169aaabbdffc49fdf1d9160c66aa`) plus uncommitted implementation files.

| Command                                                  | Result                                                                            |
| -------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`                         | Pass. Lockfile up to date. pnpm 12.28.0                                           |
| `pnpm db:generate`                                       | Pass. Prisma Client 7.9.1 from `prisma.config.ts`                                 |
| `pnpm --filter @workspace/database exec prisma validate` | Pass. Schema valid                                                                |
| `pnpm verify:migrations`                                 | Pass. `Migration guards passed (31 migrations).`                                  |
| `pnpm db:deploy`                                         | Pass. Applied `20261231120000_business_audit_and_notifications` to local `survey` |
| `pnpm lint`                                              | Pass. 12/12 packages                                                              |
| `pnpm typecheck`                                         | Pass. 14/14 tasks                                                                 |
| `pnpm test`                                              | Pass. API 575, validation 76, excel-reports 19, web 20, mobile 251                |
| `pnpm --filter api test:e2e`                             | Pass. 43 tests, 2 suites                                                          |
| `pnpm build`                                             | Pass. API, web, worker, and shared packages                                       |
| `pnpm mobile:doctor`                                     | Pass. 21/21 checks                                                                |
| `pnpm mobile:eas:verify`                                 | Pass. `@sikarwar2010/mobile` (`53453590-e236-449b-bb48-4a79c575ed2d`)             |

Worker has no unit-test script; worker lint, typecheck, and build passed as part of the workspace commands.

## APK / AAB status

**Blocked.** `EXPO_TOKEN` is not set in this environment. Preview and production EAS builds were not started. A submitted `--no-wait` job would not count as a successful APK/AAB.

## Account-access blockers

- No Expo token, so remote EAS verify and store builds cannot run here.
- Live Clerk sign-in UI was not exercised.
- Physical-device and store-install testing were not run.
- Production Dokploy deploy was not run.

## Deploy checklist

1. Apply `pnpm db:deploy` so `survey_edit_sessions`, `notifications`, and the new `survey_audits` columns exist before the new API starts.
2. Deploy API, worker, and web together so history, inbox, and complete-session clients match.
3. Confirm `CLERK_PUBLISHABLE_KEY` and `WEB_INTERNAL_URL` in the production environment.
4. Confirm mobile preview/production still use HTTPS API URLs and a live Clerk publishable key.
5. Run the dispatch-only production EAS workflow only after `EXPO_TOKEN` is available, and wait for the actual build result.

## Rollback

1. Redeploy the previous API, worker, web, and mobile builds.
2. Leave the additive migration in place. New columns and tables are unused by the previous API. Dropping them would delete new notification and session rows.
3. Do not run `migrate reset`.
4. Historical `survey_audits` rows remain readable by the previous history code.

## Files changed

Schema and migration: `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261231120000_business_audit_and_notifications/`.

API audit, sessions, history, rentals, QC, import: `apps/api/src/surveys/*`, `apps/api/src/survey-rentals/*`, `apps/api/src/qc/*`, `apps/api/src/imports/imports.service.ts`, `apps/api/src/notifications/*`.

Clients: mobile edit-session, wizard, inbox, rental editor, Hindi copy; web i18n, audit panel, notification popover, occupancy/QC history.

Worker: import success/fail/abort notifies the job owner.

Config: `.env.example`, `deploy/env/*.env.example`, `apps/mobile/eas.json`, EAS verify script, `.github/workflows/eas-production.yml`.

Regression tests cover no-op PATCH, session complete/idempotency, distinct submit/reject/approve events, actor name/role insert, unread count, mark-one, mark-all watermark, cross-user denial, duplicate fan-out skip, EN/HI rental labels, optional monthly rent, and Hindi Excel aliases. Existing mobile offline tests still passed (251 mobile tests).
