# Architecture

```text
 mobile (Expo) ──┐                         ┌── PostgreSQL 17   surveys, users, audit
                 ├── HTTPS ──► api (Nest) ─┼── Redis 8         BullMQ queues, rate limits
 web (Next.js) ──┘      ▲                  └── MinIO or S3     photos, exports
                        │                            ▲
      Clerk ────────────┘ session tokens             │
                                worker (Nest) ───────┘ exports, PDFs, photo copies
```

- The web and mobile apps hold no business rules that the API does not enforce again.
- Only the API and worker reach the database. Both use `@workspace/database`.
- The worker opens the web app's `/print/demand-notices/*` pages in Chromium to make demand-notice PDFs. Those pages need a short-lived signed token (`DEMAND_NOTICE_PRINT_SECRET`), not a session.

## Sign-in

1. Clerk signs the user in and issues a session token. The browser and phone send it as `Authorization: Bearer`.
2. `ClerkAuthGuard` verifies the signature, expiry and, when the token has one, the authorized party. `PORTAL_CLERK_SECRET_KEY` adds a second Clerk instance for the Etah portal.
3. The first verified request creates the user with the `PENDING_APPROVAL` role, which has no permissions. A `pending:` placeholder is claimed only when Clerk has verified that email. A live Clerk id is never rebound from email alone.
4. An administrator assigns the working role and area.

`BOOTSTRAP_ADMIN_CLERK_USER_IDS` or `pnpm admin:promote` names the first administrators. First sign-in never grants ADMIN. `ALLOW_DEV_AUTH=true` lets local scripts sign in as any user; the API ignores it when `NODE_ENV=production`. Clerk webhooks are optional. See [Clerk authentication architecture](clerk-authentication-architecture.md).

## Access control

Access is a role **plus an area**. `UserTenantRole` joins a user, a role, and a state, district, ULB or ward. Only an active `ADMIN` assignment without an area is platform-wide. Field roles with missing geography get no data. See [access-control policy](access-control-policy.md).

| Layer              | File (under `apps/api/src/common`)                                       | Question it answers                                         |
| ------------------ | ------------------------------------------------------------------------ | ----------------------------------------------------------- |
| `PermissionsGuard` | `guards/permissions.guard.ts`                                            | Does any active role grant this permission?                 |
| `TenantGuard`      | `guards/tenant.guard.ts`                                                 | Is the area named in the request inside the caller's areas? |
| Repository filter  | `utils/tenant-scope.util.ts` `buildTenantWhere`                          | Which rows may come back?                                   |
| Resource check     | `utils/tenant-scope.util.ts` `isGeoInScope`, `userHasPermissionInTenant` | May the caller act on this record?                          |

Rules to keep when adding an endpoint:

- Add `@RequirePermission`. Use `@RequireGlobalPermission` when the action affects every ULB, such as editing a role's permissions.
- Spread `buildTenantWhere` once and put other conditions beside it or inside an `AND` array. A second key of the same name replaces the first.
- Check a single record with `isGeoInScope`. `canAccessTenant` also accepts parents of the caller's area and is for request filters only.

`apps/api/test/access-control.e2e-spec.ts` covers these rules against a real database.

## Exports

Small exports (up to 500 rows and 2 MB) come straight from the API. Larger ones become an `ExportJob`; the worker writes the file to object storage and the API streams it back.

| Report                          | Rows written                                        |
| ------------------------------- | --------------------------------------------------- |
| Survey Data, QC Final, ward ZIP | streamed, up to `EXPORT_MAX_ROWS` (default 500,000) |
| Survey lists (Excel, CSV)       | read in batches, up to `EXPORT_MAX_ROWS`            |
| Other PDF, JSON, legacy layouts | up to 10,000; a larger scope fails with a message   |

## Owner names

The legal property owner is resolved from `co_owners` ordered by `ownerIndex`. A respondent name is used only when `relationshipWithOwner` is Self or Owner. Surveyor and tenant names are never used as the owner. Unknown ownership displays as `Not recorded`. Survey Registry, QC, survey view, reports, demand notices and the portal API share this rule.

## Rental occupancy

Occupancy is optional and defaults to `NOT_RECORDED` on existing surveys. Tenant rows live in `survey_rentals` and do not change the legal owner, Property ID, or tax calculation. Tenant mobile numbers are omitted from Excel reports and hidden from callers who cannot update or approve the survey.

## Excel Import

Excel Import is under Field Surveys at `/surveys/import`. `/import` redirects there. The live Convex ETL Sync pipeline is retired; historical migration tables remain.

## Offline survey capture

The phone creates a draft on the server, then saves edits in the background. Unsent edits stay in device storage per user and survey and are sent again after the network returns, when the app comes back to the foreground, or when the user taps Retry. Session tokens live in the device keystore (`expo-secure-store`).
