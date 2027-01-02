# Stabilization report, 1 January 2027

Base commit `1fe9ea3` plus uncommitted changes. **The application is not declared production-ready.** The EAS builds, the CI run on GitHub and tests on a physical phone are still open (section 16).

## 1. Root causes

- **Profile loop.** The profile load depended on Clerk's `user` object, which Clerk replaces often. Each replacement reloaded the profile and showed the loading state, which unmounted the signed-in app. When it mounted again, the sync provider refetched every active query and asked for the profile again.
- **429 on configuration.** The nine form catalogs share one limit of 120 requests a minute for each user, and the loop reloaded all nine each time.
- **CI.** The production-shaped environment check inherited the localhost database and Redis URLs of the test job and rejected them.

## 2. Audit findings

| Finding                                                               | State                                 |
| --------------------------------------------------------------------- | ------------------------------------- |
| Web query cache was shared by all accounts in one tab                 | Fixed: one cache for each account     |
| Viewed survey photos stayed in the phone's image cache after sign-out | Fixed: cleared at sign-out            |
| A photo was lost when Android closed the app behind the camera        | Fixed: recovered at the next start    |
| A conflict looked the same as a failed sync                           | Fixed: own state in English and Hindi |
| Clerk token was verified twice for each request                       | Fixed: once                           |
| Raw session IDs in API diagnostics                                    | Fixed: `present` or `absent`          |
| Production API accepted Clerk development keys                        | Fixed: refuses to start               |
| EAS preview workflow was green once a build was queued                | Fixed: waits for the result           |
| Container logs grew without limit                                     | Fixed: 5 files of 20 MB each          |
| Root `.env.example` contains a real Google Maps key (uncommitted)     | **Open: needs the owner**             |

Already correct, and left alone: JIT account creation under concurrency, no linking by email, role grant rules, idempotent survey creation, photo content checks and storage rollback, notification uniqueness and targeting, job retries, one database pool for each process.

Gradle's deprecation warnings come from Expo, React Native, the Android plugin and libraries, including the files that Expo generates. None comes from code in this repository. They become errors in Gradle 10, so they matter at a later Expo upgrade.

## 3. Files

`git status` lists every file. The main new ones are `profile-refresh.ts`, `photo-capture.ts`, `retry.ts`, `mobile-public-env.ts` and `test-support/` (mobile), `request-token.ts` (API) and `query-client.ts` (web). The deletion of the root `eas.json` was in the working tree before this work.

## 4 and 5. Requests and 429s, before and after

Test harness: the real session provider, layout, sync and catalog hooks with fake native modules and a counting server. Clerk replaces its user object 20 times and the user does nothing.

|                  | Before                  | After |
| ---------------- | ----------------------- | ----- |
| `GET /users/me`  | 23                      | 1     |
| Catalog requests | 459 and 522 in two runs | 1     |
| Screen mounts    | 13 and 23 in two runs   | 1     |

Standalone release APK on a Pixel 9 emulator with a local API. There is no "before" measurement for this setup.

| Step                        | `/users/me` | Catalogs | All requests | 429 |
| --------------------------- | ----------- | -------- | ------------ | --- |
| Cold start and 15 s on Home | 1           | 1        | 11           | 0   |
| Leave and return 10 times   | 0           | 0        | 1            | 0   |
| New survey, then every tab  | 0           | 0        | 4            | 0   |

The totals include background polling for the unread count. An API test sends 125 requests: 120 pass, 5 get 429 with `Retry-After`, and other users and routes are not affected.

## 6. Authentication

Clerk signs the user in, and the API verifies the token. The app loads the profile once for each session. It loads again when the user asks, when the name, phone or requested role really changes, or on return to the app after at least 60 seconds. Accounts waiting for approval are polled only while the app is open and online. Webhooks are not needed. See [Clerk architecture](clerk-authentication-architecture.md).

## 7. Caching

| Data                                                            | Fresh for                                                            |
| --------------------------------------------------------------- | -------------------------------------------------------------------- |
| Form catalogs (one request, `GET /configuration/form-catalogs`) | 30 minutes, refreshed after an administrator's change on that device |
| Other queries, mobile and web                                   | 30 seconds by default                                                |

Permanent 4xx answers are not repeated. A 429 is repeated only after the server's delay.

## 8. Offline sync

Drafts, rows and photos are stored for each user and stay on the phone after sign-out. Survey creation is unique by ULB, property and year, and rows and photos are matched before they are sent again. Retries back off with jitter. In a conflict the user chooses between their value and the server's.

## 9 and 10. Administrator and surveyor workflows

API end-to-end tests cover assignment, tenant isolation, imports, audit rows and photo access. Surveyor, supervisor, QC and pending accounts cannot give themselves the ADMIN role. On the emulator, Home, New survey (first screen), Surveys and Inbox opened with a surveyor account, and Home opened offline with saved data. Creating, submitting and reviewing a survey by hand was not done.

## 11. Database

No schema change and no new migration.

## 12 and 13. Android builds

| Build                                                           | Result                                                                                                                     |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Local debug APK (x86_64)                                        | Built and installed. The first run failed once while packaging, without a stated cause. The same step passed when repeated |
| Local release APK (x86_64, development settings, debug signing) | Built and started without a crash. Cold starts took 1.0 to 4.3 s on the emulator                                           |
| EAS preview APK                                                 | Built by EAS on 1 January from `2442613`, after the variables were added. Not tested on a phone                            |
| EAS production AAB                                              | Built by EAS from `e9a671b`. Not released; needs approval                                                                  |

The local release build fails without `packages/validation/dist`. On EAS the `eas-build-post-install` hook creates it, so that hook must stay.

## 14. Checks

| Check                                                 | Result                                            |
| ----------------------------------------------------- | ------------------------------------------------- |
| API unit and end-to-end tests                         | 614 and 50 passed                                 |
| Mobile, web, validation, excel-reports, ops tests     | 303, 30, 76, 19 and 21 passed                     |
| Lint, types, migration guards, dependency audit       | Passed; the audit accepts two documented findings |
| `turbo build --force`                                 | 8 of 8; web built again after its last change     |
| Expo doctor                                           | 21 of 21                                          |
| CI environment check, run locally                     | Failed before the fix, passes after               |
| Secret scan                                           | **Fails** on the Maps key in `.env.example`       |
| CI on GitHub, Docker image builds, Compose validation | Not run with these changes                        |

## 15. Deployment

See [deployment](deployment.md). Deploy the API and web before the mobile app. To roll back, redeploy the previous commit; there is no data to reverse.

## 16. Remaining risks and blocked checks

- Remove the Maps key from `.env.example` before any commit, and restrict it in Google Cloud.
- Set the EAS variables, build the preview APK and test it on a physical phone: camera, GPS, maps, sign-in and a full offline survey.
- Photo recovery is tested with a fake camera only.
- Rate-limit counters live in one API process. Keep one replica.
- Compose has no CPU or memory limits. Measure on the server first.
- The 1,664-line log was not supplied, so its other messages were not checked.
