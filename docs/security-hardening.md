# Security hardening

This page is the operator view of the controls on `fix/repo-stabilization`. It does not contain live secrets.

## Credentials

- Source trees and examples use placeholders only. A key that once lived in Git stays valid until the issuer revokes it. See [credential rotation](credential-rotation.md) and [environment secrets](environment-secrets.md). Pre-commit and GitHub Actions run secret scanning.
- Maps keys are split by client: `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`, `EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY`, `EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY`. The unsuffixed Expo variable remains a local fallback.
- Production requires `PHOTO_ACCESS_TOKEN_SECRET` and `METRICS_BEARER_TOKEN`. Demand-notice print tokens use `DEMAND_NOTICE_PRINT_SECRET`.
- ULB portal keys are stored hashed. Rotate and revoke through the existing ULB key flow. Historical logs must not be deleted without administrator approval.

## Request logs

HTTP logs redact Authorization, cookies, `x-api-key`, and `?token=` values. Prisma exception logs record the path only, never the query string.

## Tenant scope

Only an active `ADMIN` assignment with every geography field empty is global. Surveyors, field supervisors, and QC supervisors with missing geography receive no data. Never auto-assign a field user to an arbitrary ULB or ward.

`GET /users/field-access-audit` and `node ./scripts/ops/audit-field-staff-geo.mjs` list invalid field assignments. Both are read-only.

Role and geography changes go through `assignTenantRole`, which validates allotments and the hierarchy, then writes `SecurityAudit` and `ConfigAuditLog` in the same transaction.

## Photographs

- Interactive clients use Clerk JWT `GET /photos/:id/file`.
- Excel Parcel Images use HMAC `GET /photos/access/:id?token=`. Tokens bind photo id and expiry. Object keys never appear in those URLs.
- `GET /api/storage/*` always returns 404.
- HMAC downloads write a `ConfigAuditLog` `DOWNLOAD` row.

## Metrics

`/live`, `/ready`, `/health`, and web `/healthz` stay public. `/metrics` requires `Authorization: Bearer <METRICS_BEARER_TOKEN>`. Traefik does not route `/metrics` on the public API host. Prometheus scrapes with `credentials_file`.

## Repository data

Generated ops CSVs and `scripts/ops/open-dokploy-ports.ps1` are untracked. The example script has no production IP and no `0.0.0.0/0`. Making the GitHub repository private and purging history are administrator actions; this branch does not rewrite history or change visibility.

## Survey writes

Surveyors edit only drafts they created or are assigned, including photos, floors, and co-owners. Field supervisors monitor and reassign through the audited assign workflow. QC may correct submitted, rejected, and reopened records and does not take draft ownership. Administrators may correct in-scope non-approved surveys.

PATCH, DRAFT → IN_PROGRESS, and audit rows commit in one transaction. A stale `serverVersion` returns 409. Duplicate submit is refused.

## Release gate

The release workflow publishes images only after CI succeeds for the exact commit SHA. `main` branch protection requiring that CI check is an administrator action.

## Remaining transitive advisories

`pnpm audit --prod` still reports high findings in `deepmerge-ts` (via Prisma) and `decode-uri-component` (via Expo Router). Those toolchains are not given a major bump on this branch. `pnpm verify:audit` fails on any other high or critical production advisory.
