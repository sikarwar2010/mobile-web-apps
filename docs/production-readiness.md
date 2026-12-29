# Production readiness

This report is from commands run on `fix/repo-stabilization` on 27–28 December 2026. It does not contain live secrets or survey data.

Classifications: **FIXED AND VERIFIED**, **FIXED BUT VERIFICATION PENDING**, **BLOCKED**, **REQUIRES ADMINISTRATOR ACTION**, **ACCEPTED RISK**.

## Command results

| Command                                                       | Result                                                                                                                          |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`                              | Pass. Lockfile up to date. pnpm 12.28.0                                                                                         |
| `pnpm lint`                                                   | Pass. 13/13 packages. Web React advisory warnings are gone; `eslint-plugin-only-warn` is removed                                |
| `pnpm typecheck`                                              | Pass. 17/17 tasks, including mobile                                                                                             |
| `pnpm test`                                                   | Pass. 13/13 packages. API 565, validation 61, etl-core 48, excel-reports 19, audit-etl 11, web 18, mobile 171                   |
| `pnpm --filter api test:e2e`                                  | Pass. 39 tests, 2 suites, against isolated Postgres 17 on `:5434` and Redis 8 on `:6380`                                        |
| `pnpm db:generate`                                            | Pass                                                                                                                            |
| `pnpm db:deploy`                                              | Pass. 27 migrations, none pending                                                                                               |
| `pnpm verify:migrations`                                      | Pass. `Migration guards passed (27 migrations).`                                                                                |
| `pnpm verify:audit`                                           | Pass with documented highs only: `deepmerge-ts`, `decode-uri-component`                                                         |
| `pnpm build`                                                  | Pass, including Next.js 16.4.5. No `next/font/google` remains                                                                   |
| `docker compose -f docker-compose.yml config --quiet`         | Pass                                                                                                                            |
| `docker compose -f docker-compose.dokploy.yml config --quiet` | Pass                                                                                                                            |
| `docker build` API / web / worker                             | Pass. Images `api-survey-api:local`, `api-survey-web:local`, `api-survey-worker:local`                                          |
| Disposable container smoke                                    | Pass. API `/live` `/ready`, web `/healthz`, worker `/live` `/ready`                                                             |
| Survey Data 10k stream                                        | Pass. 10,000 rows, 10,000 Parcel Images, 2,548,716 bytes, 5,245 ms. Links are `/photos/access/:id?token=`                       |
| CSV Hindi + formula cells                                     | Pass. `रमेश कुमार` preserved; `=1+1` neutralized; phone numbers kept                                                            |
| Report PDF (`pdfkit`)                                         | Pass. `%PDF-` header, 1,428 bytes                                                                                               |
| Demand-notice print API                                       | Pass. `GET /demand-notices/print/ward` returned 1 approved notice                                                               |
| Demand-notice Chromium PDF                                    | Blocked. Print page returned 500 because the host Clerk publishable key is a 10-character CI placeholder, not a valid Clerk key |
| Android / iOS `expo export`                                   | Pass. Android bundle 7 MB; iOS bundle 6.8 MB                                                                                    |
| `adb devices`                                                 | No device or emulator attached                                                                                                  |
| `git diff --check`                                            | Fails only on preserved local `apps/api/.prettierrc` trailing whitespace / CRLF. That file was left untouched                   |

API `/ready` latency on the smoke stack, 20 samples: min 25 ms, p50 31 ms, p95 35 ms, max 110 ms. No query-plan or bundle change was made from that sample.

## Original and remaining items

| Item                                                    | Classification                 | Evidence                                                                                                                                                                  |
| ------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Maps key removed from tracked source; placeholders only | FIXED AND VERIFIED             | No `AIza` in the working tree. Keys split for web / Android / iOS                                                                                                         |
| Rotate / revoke the historical Maps key                 | REQUIRES ADMINISTRATOR ACTION  | See [credential rotation](credential-rotation.md). Removing the key from Git does not revoke it                                                                           |
| Request-log and Prisma exception redaction              | FIXED AND VERIFIED             | Exception-filter unit test keeps `?token=` out of logs and response path                                                                                                  |
| ULB API key hash / rotate / revoke                      | FIXED AND VERIFIED             | Existing repository flow kept. Historical log deletion is an administrator decision                                                                                       |
| Fail-closed tenant scope for geo-less field roles       | FIXED AND VERIFIED             | Only active all-null `ADMIN` is global. Unit tests and e2e cover geo-less and cross-geo denial                                                                            |
| Read-only field-staff geography audit                   | FIXED AND VERIFIED             | `GET /users/field-access-audit` and `node ./scripts/ops/audit-field-staff-geo.mjs`. Isolated DB listed leftover e2e fixtures; production SQL remains an administrator run |
| Never auto-assign field users                           | FIXED AND VERIFIED             | Assignment still goes through `assignTenantRole` with hierarchy checks and audit rows                                                                                     |
| Close public `/api/storage/*`                           | FIXED AND VERIFIED             | Smoke and e2e return 404                                                                                                                                                  |
| HMAC photo access for Excel                             | FIXED AND VERIFIED             | Forged / expired / mismatched tokens fail. Downloads write `ConfigAuditLog` `DOWNLOAD`. 10k workbook links contain photo ids, not object keys                             |
| Protect `/metrics`                                      | FIXED AND VERIFIED             | Unauthenticated scrape 401; bearer scrape 200 on API and worker. Traefik excludes `/metrics`                                                                              |
| Untrack ops CSVs and production IP script               | FIXED AND VERIFIED             | Files deleted from the index; `.gitignore` covers them. Example script has no production IP                                                                               |
| Make GitHub repository private; purge leaked history    | REQUIRES ADMINISTRATOR ACTION  | History was not rewritten and visibility was not changed                                                                                                                  |
| Husky pre-commit and lint-staged                        | FIXED AND VERIFIED             | `.husky/pre-commit` runs `pnpm exec lint-staged`                                                                                                                          |
| `main` branch protection requiring CI                   | REQUIRES ADMINISTRATOR ACTION  | Documented only. Not applied                                                                                                                                              |
| Release workflow waits for CI on the exact SHA          | FIXED BUT VERIFICATION PENDING | `.github/workflows/release.yml` `require-ci` job is present. GitHub Actions was not run from this machine                                                                 |
| Strict draft ownership and transactional PATCH          | FIXED AND VERIFIED             | Owner / QC / admin rules, `serverVersion` 409, e2e concurrent PATCH                                                                                                       |
| Self-hosted fonts                                       | FIXED AND VERIFIED             | Geist, Geist Mono, Noto Sans Devanagari under `apps/web/fonts`. Production web build succeeded                                                                            |
| Replace web `xlsx`                                      | FIXED AND VERIFIED             | Web uses ExcelJS. Docker web build failed until the browser bundle was used for Client Component SSR                                                                      |
| Remaining `pnpm audit` highs                            | ACCEPTED RISK                  | Prisma and Expo majors were not overridden. `pnpm verify:audit` fails on any other high or critical production advisory                                                   |
| React hook warnings                                     | FIXED AND VERIFIED             | `pnpm lint` passes with warnings treated as failures                                                                                                                      |
| Excel / CSV / JSON / ZIP / municipality / QC reports    | FIXED AND VERIFIED             | Package tests, API excel specs, CSV check, 10k stream. Earlier municipality and QC workbook generation on this branch also succeeded                                      |
| Demand-notice PDF via Chromium                          | BLOCKED                        | API print data works. Web print routes need a valid Clerk publishable key. Live Clerk keys were not present                                                               |
| Migration guards and Postgres 17 apply                  | FIXED AND VERIFIED             | 27 migrations kept; guards pass; `db:deploy` reports none pending                                                                                                         |
| Docker images and running health                        | FIXED AND VERIFIED             | Images built. Containers reached health. Windows CRLF on entrypoints is stripped in the Dockerfiles and `.gitattributes`                                                  |
| Mobile lint, typecheck, tests, JS bundles               | FIXED AND VERIFIED             | Android and iOS exports succeeded                                                                                                                                         |
| Physical device / emulator mobile testing               | BLOCKED                        | No device attached. Bundling is not device verification                                                                                                                   |
| Live Clerk sign-in on web and mobile                    | BLOCKED                        | Host Clerk values are CI placeholders. Unit and e2e coverage use local tokens only                                                                                        |
| Production field-staff SQL audit                        | REQUIRES ADMINISTRATOR ACTION  | Run the read-only script against production. Do not auto-assign                                                                                                           |
| Historical application logs                             | REQUIRES ADMINISTRATOR ACTION  | Do not delete without administrator approval                                                                                                                              |
| Rotate ULB API keys if they appeared in old logs        | REQUIRES ADMINISTRATOR ACTION  | Use the existing rotate / revoke flow                                                                                                                                     |

## Local smoke notes

Disposable containers used isolated Postgres `:5434`, Redis `:6380`, and MinIO `:9002`. Demo seed created three sample surveys, including one QC-approved notice. The smoke API accepted placeholder Clerk secrets because health and HMAC print routes do not call Clerk. The web print page still runs `clerkMiddleware()`, so it needs a real publishable key.

`apps/web` Docker builds now load `exceljs/dist/exceljs.min.js` in the browser download helper. The Node ExcelJS entry pulls `unzipper` and `@aws-sdk/client-s3`, which the pruned web image does not install.

## Out of scope on this branch

The branch was not pushed. No pull request, merge, production deploy, Git history rewrite, repository visibility change, or destructive database reset was performed.
