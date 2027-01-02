# Google sign-in: audit and report

2 January 2027, on top of commit `2442613`. Setup instructions are in [Google sign-in and Maps](google-sign-in-and-maps.md), the design in [Clerk authentication architecture](clerk-authentication-architecture.md).

**Google sign-in does not work in production yet.** Two settings outside this repository block it, one for the website and one more for the app. Nobody has completed a real Google sign-in since they were found. Run `pnpm verify:google-signin` after changing them.

## Root causes

| Problem                                                                            | Cause                                                                                                                        | Evidence                                                                                                | State                                     |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `oauth_google does not match…` and no Google button on the website                 | Google was off in Clerk production                                                                                           | Clerk now reports it enabled for sign-in and sign-up, and the button shows on `/sign-in` and `/sign-up` | Solved in the dashboard before this audit |
| Google answers `Error 400: redirect_uri_mismatch`                                  | The Google OAuth client does not list Clerk's redirect URI                                                                   | Live request, 2 January                                                                                 | **Open: step 1 below**                    |
| The app cannot start Google sign-in                                                | `surveyapp://sso-callback` is not on the allowlist of the Clerk **production** instance. The development instance accepts it | Live request, 2 January                                                                                 | **Open: step 2 below**                    |
| `CFG_API_MISSING` in EAS builds                                                    | The EAS environments had no variables                                                                                        | Both now have the API address and the live key. The preview and production checks pass                  | Solved before this audit                  |
| A person whose new Clerk email belongs to another account got 409 on every request | The profile refresh tried to save the taken email                                                                            | Failing test, then fixed                                                                                | Fixed in code                             |
| One screen opening with an old profile made one Clerk call per request (10 for 10) | No sharing between simultaneous requests                                                                                     | Failing test, then fixed                                                                                | Fixed in code                             |
| The alert `GoogleSignInNotEnabled` would not fire for the open app problem         | The app reported it as an ordinary failure                                                                                   | Failing case in the unit test                                                                           | Fixed in code                             |
| English sign-in errors in the Hindi app                                            | About 45 messages had no Hindi text                                                                                          | New test compares every message                                                                         | Fixed in code                             |
| Secret scan red on `main`                                                          | False alarm on the CI-only Grafana password                                                                                  | Rule `curl-auth-user`, `ci.yml`                                                                         | Allowlisted; GitHub has not run it yet    |

## What you have to change

1. **Google Cloud Console → Credentials →** the web client `918253216308-fc3p0q6vqhuk3r7vkorfe3d66r948bsf…`
   - Authorized redirect URI: `https://clerk.survey.ringerlabs.com/v1/oauth_callback`
   - Authorized JavaScript origin: `https://survey.ringerlabs.com`
2. **Clerk Dashboard → production → Native applications → Allowlist for mobile SSO redirect:** add `surveyapp://sso-callback`. Installed apps work without a new build.
3. **Google Cloud Console → OAuth consent screen:** confirm that it is published. In testing mode only listed people can sign in.
4. Run `pnpm verify:google-signin`. All four lines must say `OK`.
5. Sign in once on the website and once on the preview APK with a new Google account. Both must reach "Waiting for approval" and show one user in the administration.

Could not be read from here, so please check: the Android app registration and SHA-256 in Clerk (`eas credentials --platform android` shows the value), branch protection on `main`, and whether Dokploy deploys only after CI is green. Today Dokploy rebuilds from Git whatever CI says.

Do not create a second Google client, EAS project or keystore for any of this.

## What changed

- **API:** simultaneous requests share one Clerk profile call until the profile is saved. An email clash keeps the old email and writes a warning instead of locking the person out. Duplicate pending roles are resolved in a fixed order. No database migration is needed.
- **Mobile:** a cancelled Google sign-in shows a neutral note, not an error. Hindi text for every sign-in message. Clerk settings problems are reported as such.
- **Monitoring:** the metric `auth_client_google_sign_in_duration_seconds` and its panel, and a clearer alert.
- **CI:** the new sign-in tests run in the existing end-to-end job. `release.yml` also waits for the secret scan. Releases and production EAS builds stop while `verify:google-signin` fails, so **both are blocked until steps 1 and 2 are done**.
- **Tools:** `pnpm verify:google-signin` and `scripts/load/auth-bootstrap.mjs`.

Environment templates were checked and not changed: `.env.example`, `apps/mobile/.env.example` and `deploy/env/*.example` hold the right names and no real values.

## Test matrix

"Automated" means a test against the real API guard, a real PostgreSQL database and really signed tokens, with Clerk's own server replaced by a stand-in, or a mobile test with a simulated phone. It does not replace a sign-in with a real account.

| #     | Scenario                              | Automated                                                                      | Real account or device                       |
| ----- | ------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------- |
| 1     | New Google user, web                  | Passed (from the Clerk session onwards)                                        | **Blocked** by step 1                        |
| 2     | New Google user, mobile               | Passed (same)                                                                  | **Blocked** by steps 1 and 2                 |
| 3     | Existing user, Google                 | Passed                                                                         | **Blocked**                                  |
| 4     | Linking an email and password account | Passed: same id and role                                                       | **Blocked**                                  |
| 5     | Same account on web and mobile        | Passed                                                                         | **Blocked**                                  |
| 6     | No duplicate users                    | Passed: 40 simultaneous requests create one user                               | Not run                                      |
| 7–9   | Administrator, surveyor and QC access | Passed                                                                         | Not run                                      |
| 10    | Pending user sees no data             | Passed                                                                         | Not run                                      |
| 11    | Suspended user refused                | Passed, with 401 (see below)                                                   | Not run                                      |
| 12–13 | Invalid and expired token             | Passed                                                                         | Live API answers 401 without a token         |
| 14    | Cancelled sign-in                     | Passed for the result; the neutral note is only type-checked                   | Not run                                      |
| 15    | Network loss while signing in         | Partly: messages, retry rules and a Clerk outage                               | Not run                                      |
| 16    | App restart after sign-in             | Passed for Android closing the app during sign-in                              | Not run                                      |
| 17    | Sign-out and account switch           | Passed                                                                         | Not run                                      |
| 18    | Wrong mobile redirect                 | Passed                                                                         | Seen live: this is step 2                    |
| 19    | Missing environment variable          | Passed                                                                         | EAS checks passed for preview and production |
| 20    | Preview APK                           | The APK of `2442613` was built by EAS                                          | **Not run**                                  |
| 21    | Production release                    | The bundle of `e9a671b` was built by EAS                                       | **Not run**                                  |
| 22    | Offline drafts kept                   | Passed                                                                         | Not run                                      |
| 23    | Create and submit a survey            | Partly: the API tests cover creating and editing, the offline tests submitting | Not run                                      |
| 24    | Area permissions                      | Passed                                                                         | Not run                                      |
| 25    | Many people at once                   | Passed without errors up to 500; the speed targets were missed from 100        | Not on the production server                 |

A suspended account gets 401 and not 403. Installed apps recognise that answer and then stop syncing and keep the drafts, so changing it would break them.

## Checks run on 2 January 2027

| Check                                                                                    | Result                                                                                  |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Frozen install, lint, type check, build                                                  | Passed. The web build came from the Turborepo cache, because no web file changed        |
| Unit tests                                                                               | API 637, mobile 341, validation 78, web 35, operations 31, Excel reports 19: all passed |
| API end-to-end tests                                                                     | 71 passed                                                                               |
| Prisma validate, migration status and guards, dependency audit, working-tree secret scan | Passed                                                                                  |
| Expo config, `expo install --check`, `expo-doctor`, EAS project check                    | Passed                                                                                  |
| Generated native links                                                                   | Android intent filter and iOS URL scheme contain `surveyapp`                            |
| `verify:google-signin` against production                                                | **Failed on two of four**, as described above                                           |
| Docker images, Gitleaks, the changed GitHub workflows                                    | **Not run here.** They run on GitHub after a push                                       |

## Performance

Measured on one Windows laptop: one API process, PostgreSQL 17 with 100,000 surveys, and a slower stand-in for Redis. People arrive over two seconds, load their profile and the first screen, and repeat every one to three seconds for ten seconds. Time at Google and Clerk is **not** included. This is not a measurement of the production server.

P95 in milliseconds. **Bold** misses the target.

| Operation                       | Target | 10 users | 50 users | 100 users | 500 users |
| ------------------------------- | ------ | -------- | -------- | --------- | --------- |
| Token verification, cached keys | 20     | 3.7      | 9.3      | **44**    | **40**    |
| Loading the user and roles      | 200    | 5.7      | 9.8      | 77        | **2,216** |
| Cached master data              | 150    | 24       | 48       | **178**   | **2,365** |
| Survey list (`/surveys`)        | 500    | 51       | 65       | 281       | **4,929** |
| Sign-in bootstrap (`/users/me`) | 500    | 30       | 56       | 301       | **5,415** |

`/users/me` in full:

| Users | P5  | P50   | P95   | P99   | Average | All requests/s | Failed |
| ----- | --- | ----- | ----- | ----- | ------- | -------------- | ------ |
| 10    | 6.7 | 10    | 30    | 34    | 13      | 14             | 0      |
| 50    | 7.1 | 18    | 56    | 79    | 24      | 58             | 0      |
| 100   | 21  | 122   | 301   | 368   | 139     | 103            | 0      |
| 500   | 260 | 2,997 | 5,415 | 6,083 | 2,991   | 128            | 0      |

50 users meet every target, 100 users miss two and 500 miss all. Nothing failed. With `/users/me` alone, 100 users meet every target and 500 reach a P95 of 1,772 ms.

The limit is the single API process: its one processor core was busy about 97% of the time during the profile. A third of that was writing to the database connection, which is slower on Windows than on Linux. The token figure rises for the same reason, because requests wait for the core. More capacity needs a second API process, and that first needs the rate-limit counters in Redis ([Deployment](deployment.md#rate-limits-and-scaling)). Permissions are deliberately read on every request and were not cached to gain speed.

## Building the app

Steps 1 and 2 need no new build. The code changes do:

1. `pnpm mobile:eas:preflight:preview`
2. `pnpm mobile:build:preview` gives an APK. Install it and do step 5 above.
3. `pnpm mobile:build:production` gives the Play Store bundle, after approval.

Deploy the API before the app, as in [Deployment](deployment.md#order-of-a-release-that-includes-the-mobile-app).
