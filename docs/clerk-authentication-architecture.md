# Clerk authentication architecture

This document describes how Clerk identity, PostgreSQL authorization, web, and mobile stay consistent without requiring Clerk webhooks.

## 1. Goals

- Keep Clerk as the identity provider and PostgreSQL as the authorization source of truth.
- Verify every protected API request with a Clerk session JWT.
- Provision a local user on first verified login.
- Refuse automatic merge of two live Clerk accounts that share an email.
- Start production without `CLERK_WEBHOOK_SIGNING_SECRET`.
- Disable a local account only when Clerk deletion or ban is confirmed.

## 2. Components

| Surface       | Responsibility                                                                            |
| ------------- | ----------------------------------------------------------------------------------------- |
| `apps/web`    | Clerk session UI, `proxy.ts` session context, dashboard `auth.protect()`, `GET /users/me` |
| `apps/mobile` | `@clerk/expo` session, token cache, `GET /users/me` bootstrap, pending/disabled screens   |
| `apps/api`    | JWT verification, JIT provisioning, RBAC, optional webhook, periodic reconcile            |
| PostgreSQL    | `User`, `UserTenantRole`, `SecurityAudit`, `Notification`                                 |
| Clerk         | Sign-in, session tokens, user profile, ban/delete                                         |

The worker never verifies Clerk webhooks and never required the webhook signing secret.

## 3. Request authentication

1. The client sends `Authorization: Bearer <session JWT>`.
2. `ClerkAuthGuard` verifies the token with `@clerk/backend` `verifyToken` (JWKS, expiry, issuer).
3. When the token includes `azp`, it must match `CLERK_AUTHORIZED_PARTIES`. Native Expo tokens may omit `azp`.
4. `PORTAL_CLERK_SECRET_KEY` adds a second Clerk instance. Portal sessions never grant first-sign-in ADMIN.
5. The guard never logs the raw token.
6. The Clerk profile is refreshed at most once a minute for each person. Requests that arrive together share one Clerk call.

`ALLOW_DEV_AUTH=true` is ignored when `NODE_ENV=production`.

## 4. Local identity

`ClerkIdentityService` is the only JIT/provision/refresh path.

1. Lookup by verified Clerk `sub` (`User.clerkUserId`).
2. If missing, fetch the Clerk profile. A missing email refuses create. The API does not insert `@clerk.local` rows on a failed profile fetch.
3. A `pending:` placeholder may be claimed only when Clerk verified that email. Internal `User.id`, roles, and surveys stay on the same row.
4. If a live different `clerkUserId` already owns the email, the API returns 401. It does not create a second row and does not rebind the live id.
5. First create writes the user, `PENDING_APPROVAL` when no bootstrap ADMIN applies, and one `USER_PROVISIONED` audit in one transaction.
6. Concurrent first login that hits unique constraint `P2002` reloads the winner. The client does not receive 409.
7. Profile refresh updates name, email, and phone only. Roles and geography are never overwritten by login or sync.

`UserUpsertService` uses the same linking rule: email may claim only a `pending:` row. A live different Clerk id is skipped, not merged.

## 5. Authorization

Authorization is PostgreSQL `User` + `UserTenantRole`. Clerk roles are not used.

New users receive `PENDING_APPROVAL` with no working permissions until an administrator assigns a role and, for field roles, geography.

`GET /users/me` remains the client bootstrap contract. `POST /users/sync` may record `requestedRole` while the account is pending. Client `fullName` and `phone` are ignored; Clerk is authoritative.

First sign-in never grants ADMIN. Bootstrap is `BOOTSTRAP_ADMIN_CLERK_USER_IDS` or `pnpm admin:promote`. Seed bootstrap does not reactivate a locally suspended bootstrap user.

Admin `PATCH /users/:id` with `isActive: false` calls `deactivateIdentity`, drops active roles, and writes `USER_DEACTIVATED`.

## 6. Clerk deletion, ban, and temporary errors

On a profile refresh:

- Confirmed Clerk 404 or `banned` deactivates the local account and returns 401.
- HTTP 429, 5xx, or network errors keep a local active account.
- First login cannot create a user when the Clerk profile cannot be fetched; the client retries.

Without webhooks, a Clerk deletion is observed on the next profile refresh (TTL 60 seconds) or the next reconcile. That delay is expected.

## 7. Optional webhook

`POST /webhooks/clerk` remains available.

- Missing signing secret: reject.
- Present secret: verify Svix. Unverified events are rejected.
- Upsert uses the same identity rules as login and sync.

Production boot, Compose, and Dokploy preflight do not require `CLERK_WEBHOOK_SIGNING_SECRET`. Presence may still be logged as `SET` / `EMPTY` / `UNSET`.

## 8. Reconciliation

Admin `POST /users/sync-from-clerk` paginates the admin Clerk instance, upserts users, and deactivates local accounts Clerk no longer has.

The API also runs the same reconcile on `CLERK_RECONCILE_INTERVAL_MS` (default 6 hours). `0` disables the scheduler. Replicas take a Redis lock so only one reconcile runs at a time. Clerk list/get calls retry HTTP 429 with bounded backoff; a remaining 429 still skips deactivation.

Deactivation is skipped when:

- the Clerk list fails, including 429
- the walk is incomplete
- the list is empty
- admin sync cannot find the signed-in actor in the Clerk list (wrong instance key)

Banned Clerk users found during the walk are deactivated locally.

## 9. Notifications and audit

- First provision writes one `USER_PROVISIONED` audit. Login and background refresh do not.
- The affected user is notified on approval, suspension, and role assignment.
- Notifications use unique `eventId` values so retries do not duplicate rows.
- Existing Mark all as read is unchanged.

## 10. Web and mobile

Web keeps layout-scoped `auth.protect()`, pending/disabled screens, and the shared `/dashboard` landing. Production web refuses a non-`pk_live_` publishable key.

Mobile keeps Expo owner `sikarwar2010`, EAS project `53453590-e236-449b-bb48-4a79c575ed2d`, package/bundle `com.ringerlabs.surveymobile`, scheme `surveyapp`, and SSO `surveyapp://sso-callback`.

Mobile retries a Nest 401 once with a fresh Clerk token. A disabled-account 401 stops offline sync and keeps drafts. Disablement is not treated as a transient retry.

## 11. Dokploy and environment

Production still requires:

- `CLERK_SECRET_KEY`
- `CLERK_PUBLISHABLE_KEY`
- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`
- `CLERK_AUTHORIZED_PARTIES` (`https://survey.ringerlabs.com`)
- Clerk Frontend API `https://clerk.survey.ringerlabs.com`
- `APP_URL`, `API_URL`, `NEXT_PUBLIC_API_URL`, `CORS_ORIGIN`

`CLERK_WEBHOOK_SIGNING_SECRET` is optional. Do not commit secrets. Do not change live Dokploy credentials as part of this repository change.

Expo production builds require `pk_live_`.

## 12. Verification and rollback

Required checks after this change:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm --filter api test:e2e
pnpm db:generate
pnpm test:ops
docker compose -f docker-compose.dokploy.yml config
pnpm --filter mobile expo:doctor
pnpm build
```

Live Clerk sign-in on web and mobile remains a documented manual check. `pnpm verify:google-signin` checks the Clerk and Google settings before it. Latest results: [Google sign-in report](google-auth-report.md).

Results for this implementation are recorded below after the commands run.

### Rollback

Redeploy the previous Git commit via Dokploy. Database rollback is backup restore. Do not reset production user rows. If an optional webhook secret is restored later, unsigned webhook traffic is still rejected.

### Verification results

Recorded on 31 December 2026 from this workspace. Live Clerk sign-in on web and mobile was not run.

| Command                                                  | Result                                                                                                                                               |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm lint`                                              | Passed. 12 tasks successful.                                                                                                                         |
| `pnpm typecheck`                                         | Passed. 14 tasks successful.                                                                                                                         |
| `pnpm test`                                              | Passed. API 99 suites / 593 tests; web 24 tests; mobile 252 tests; validation 10 suites / 76 tests; excel-reports 6 suites / 19 tests; ops 21 tests. |
| `pnpm --filter api test:e2e`                             | Passed. 2 suites / 43 tests, including geo access control.                                                                                           |
| `pnpm db:generate`                                       | Passed. Prisma Client 7.9.1 generated.                                                                                                               |
| `pnpm --filter @workspace/database exec prisma validate` | Passed. Schema is valid.                                                                                                                             |
| `pnpm test:ops`                                          | Passed. 21 tests, including Dokploy compose without a webhook secret.                                                                                |
| `docker compose -f docker-compose.yml config`            | Passed.                                                                                                                                              |
| `docker compose -f docker-compose.dokploy.yml config`    | Passed with CI-only fakes and `CLERK_WEBHOOK_SIGNING_SECRET` unset.                                                                                  |
| `pnpm --filter mobile expo:doctor`                       | Passed. 21/21 checks.                                                                                                                                |
| `pnpm build`                                             | Passed, including the Next.js 16.5.3 web production build with a `pk_live_` publishable key.                                                         |

CI production web builds now use a `pk_live_` publishable key because production web refuses `pk_test_`.
