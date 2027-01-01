# Mobile (Expo)

Expo SDK 57 / React Native field client in the `api-survey-apps` Turborepo.

Package name: `mobile` (`pnpm --filter mobile …`).

## Prerequisites

- From the **repository root**: Node 24+, pnpm (`corepack enable`)
- For Android: Android Studio, Android SDK, an emulator (AVD). The launch script uses `ANDROID_HOME` / `ANDROID_SDK_ROOT`, then the standard SDK folder for this OS.
- Do not hardcode emulator names; the launch script discovers AVDs (override with `ANDROID_AVD=<name>`)

## Environment

Copy [`deploy/env/mobile.env.example`](../../deploy/env/mobile.env.example) to `apps/mobile/.env` (or `.env.local`):

```bash
EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_…
```

| Variable                            | Purpose                                                                                                         |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `EXPO_PUBLIC_API_URL`               | Nest API base URL (no trailing slash). Leave empty for local work. Required (HTTPS) for preview and production. |
| `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk **publishable** key only. Never put `CLERK_SECRET_KEY` here.                                              |

### Clerk keys: development vs production

Local Expo / Metro should use a Clerk **development** publishable key (`pk_test_…`). The LogBox warning _“Clerk has been loaded with development keys”_ is **expected** in that setup — Clerk limits development instances and reminds you not to ship them to production.

#### Preview vs production (EAS)

`apps/mobile/eas.json` defines three build profiles bound to EAS environments:

| Profile       | EAS environment | Typical API                  | Clerk key family      |
| ------------- | --------------- | ---------------------------- | --------------------- |
| `development` | `development`   | local / staging Nest         | `pk_test_…`           |
| `preview`     | `preview`       | staging/preview Nest (HTTPS) | staging / `pk_test_…` |
| `production`  | `production`    | `https://api.survey.ringerlabs.com` | production `pk_live_…` for `clerk.survey.ringerlabs.com` |

The Expo project is pinned in `apps/mobile/app.config.ts` as `@sikarwar2010/mobile` with project ID `53453590-e236-449b-bb48-4a79c575ed2d`. Keep `owner` and `extra.eas.projectId` in that file; do not add a second Expo config at the repo root. Authenticate with `sikarwar2010` or an authorized `EXPO_TOKEN` and verify access to the linked project before remote EAS commands. Preserve existing signing credentials for app updates. Before a cloud build, run `pnpm mobile:eas:verify`, `pnpm mobile:eas:preflight:preview` (or `:production`), which checks the variables stored in that EAS environment, and, when signed in, `pnpm mobile:eas:verify:remote`. Set the three `EXPO_PUBLIC_*` names in each EAS environment. If preview uses `https://api.survey.ringerlabs.com`, it must use the production Clerk publishable key for `clerk.survey.ringerlabs.com`.

Cloud builds authenticate with `eas login` locally or with the `EXPO_TOKEN` secret in GitHub Actions. Create the token on the **sikarwar2010** Expo account. Store it as a Windows User environment variable and as the GitHub Actions secret `EXPO_TOKEN`. Never commit the token value.

#### Production / release builds

Before bundling a store or other release binary, set release env (EAS environment `production`, CI, or a local release `.env`) so Expo inlines the production values at build time:

```bash
EXPO_PUBLIC_API_URL=https://your-api.example.com
EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_live_…
```

- Use the same Clerk **production** instance publishable key as web (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` / `pk_live_…` from the Clerk Dashboard).
- Never put `CLERK_SECRET_KEY` in the mobile app.
- Nest API must use the matching production Clerk secret so session JWTs validate.
- Production builds require a well-formed `pk_live_` Clerk publishable key for `clerk.survey.ringerlabs.com`. Preview may use a staging `pk_test_` key only with a non-production HTTPS API. Placeholder, malformed, or mismatched keys fail the EAS pre-install hook (`CFG_*` codes). Non-HTTPS / loopback API URLs are rejected outside development, and production accepts only `api.survey.ringerlabs.com`. Store the variables as plain text or sensitive: EAS does not give secret variables to local commands, so the preflight and `eas build` would report them missing (see `src/lib/mobile-public-env.ts`).

### Local API URL by device

| Client           | URL when env unset / typical local value                                                                                           |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Android emulator | `http://10.0.2.2:4000`                                                                                                             |
| iOS simulator    | `http://localhost:4000`                                                                                                            |
| Physical device  | LAN IP of your machine on port 4000 (e.g. `http://192.168.1.20:4000`). If unset, the app uses the Expo Metro host IP on port 4000. |

Start Nest (`pnpm --filter api dev`) before signing in. The app calls `GET /users/me` with the Clerk session JWT after login.

Never put API secrets, Clerk secret keys, database URLs, or AWS credentials in the mobile app.

## Auth & onboarding

1. Sign up / sign in with Clerk (email + password with email verification, or **Continue with Google** browser OAuth). Use **Forgot password?** on the sign-in screen to reset via email code.
2. Nest upserts the user on the first authenticated API call and assigns `PENDING_APPROVAL`. First sign-in never grants ADMIN. Bootstrap admins come from `BOOTSTRAP_ADMIN_CLERK_USER_IDS` or `pnpm admin:promote`.
3. Until an admin assigns a working role (web **User onboard**), the app shows **Access pending**. Use **Refresh status** after onboarding.
4. Disabled accounts (`isActive: false`) show **Account disabled** and must sign out.

### Surveyor vs admin

| Who                                                                                    | After first mobile login                                                                                                                               |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Bootstrap admin (Clerk ID in `BOOTSTRAP_ADMIN_CLERK_USER_IDS` or `pnpm admin:promote`) | Nest promotes to **ADMIN** → **ready** → **Admin dashboard** (`/(app)/admin`)                                                                          |
| Surveyor / Field supervisor / QC supervisor (after web onboarding)                     | Nest assigns working role + permissions → **ready** → **Survey dashboard** (`/(app)/survey`)                                                           |
| Typical new user                                                                       | Nest assigns **PENDING_APPROVAL** (no permissions) → **Access pending** until a web admin assigns **SURVEYOR** (with ULB/ward) or another working role |

Mobile never auto-assigns SURVEYOR. Role and geography are granted only via the web admin.

### Session verification errors (“Unable to continue”)

After Clerk sign-in the app calls Nest `GET /users/me` with the session JWT. Failures show **Unable to continue** with a status-specific message (no longer a blanket “server temporarily unavailable” for every 5xx).

Important distinctions:

| Message                                 | Meaning                                                                                                                                      |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Authentication session expired…         | Nest reported an expired session token, or Clerk JWT subject never aligned after rotation retries                                            |
| Could not obtain a session token…       | Clerk still reports signed-in but `getToken()` returned nothing — Retry or Sign out                                                          |
| The server rejected this session token… | Nest rejected the JWT — often **wrong Clerk instance** (invalid signature / issuer) or a **present** `azp` not on `CLERK_AUTHORIZED_PARTIES` |

Checklist:

1. Nest API is running (`pnpm --filter api dev`) and reachable — Android emulator: `EXPO_PUBLIC_API_URL=http://10.0.2.2:4000`.
2. Database migrations are applied after pulling schema changes: `pnpm db:deploy` (includes `User.requestedRole`). A missing column returns HTTP 500 with a schema message — apply migrations, then Retry.
3. Mobile `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` and API `CLERK_SECRET_KEY` are from the **same** Clerk instance (`pk_test_` with `sk_test_`).
4. Local API: leave `CLERK_AUTHORIZED_PARTIES` **empty**, or set only browser Origins. Expo tokens usually have **no** `azp`; the API accepts missing `azp` after signature verification. Do not invent a `mobile://` party.
5. Production: `CLERK_AUTHORIZED_PARTIES` should list web Origins (`https://admin…`). A wrong **present** `azp` still 401s; missing `azp` (native) does not.
6. In `__DEV__`, network/timeout errors include the API base URL to speed up diagnosis.

If sign-in asks for a **verification code**, that is Clerk second-factor / email verification — enter the code on mobile (do not treat it as a dead-end “use web admin” unless TOTP/SMS is required).

The Clerk LogBox toast about **development keys** is expected for local Expo and is not this error.

### Google OAuth (Clerk Dashboard)

Canonical native SSO redirect URI (exact match, **no trailing slash**):

```text
surveyapp://sso-callback
```

This matches `scheme: "surveyapp"` in `app.config.ts` and the Expo Router route `src/app/sso-callback.tsx`. The app builds it via `getNativeSsoRedirectUrl()` in `src/features/auth/lib/native-sso-redirect.ts`.

1. Enable the **Google** social connection on the **same** Clerk instance as `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` for that build.
2. Clerk Dashboard → **Native applications** → **Allowlist for mobile SSO redirect** → add exactly `surveyapp://sso-callback`.
3. Repeat step 2 on **every** Clerk instance used by mobile:
   - **Local / development** (`pk_test_…` in Metro / EAS `development`)
   - **Preview** (EAS environment `preview` publishable key — often a staging `pk_test_` instance)
   - **Production** (`pk_live_…` in EAS `production`)
     Allowlisting Preview does **not** apply to Production (and the reverse).
4. Ensure **Email + password** and **Email verification code** are enabled for email flows.
5. Keep **Account linking** enabled for social connections so Google sign-in joins the existing email/password Clerk user instead of creating a second Clerk user for the same verified email.
6. If custom mobile sign-up/sign-in fail with captcha errors, disable or reconfigure **Bot protection** for that Clerk instance so custom Expo flows are allowed.

Do not confuse this with Google Cloud “Authorized redirect URIs” for the Google OAuth client — those belong to Clerk’s Google connection setup (`https://clerk.sdvedutech.in/v1/oauth_callback`). The error `does not match an authorized redirect URI` with `surveyapp://sso-callback` is the **Clerk native allowlist**.

When Google still creates a separate Clerk user (legacy duplicates), Nest rebinds the application `User.clerkUserId` to the authenticated session subject only when Clerk reports a **verified** email match — preserving the same `User.id`, roles, and survey history. Unverified email matches are refused.

### Nest API auth notes

- Nest validates the Clerk session JWT with `CLERK_SECRET_KEY` from the **same** Clerk instance as the mobile publishable key (test with test, live with live).
- If `CLERK_AUTHORIZED_PARTIES` is set, browser tokens with a present `azp` must match that list. Expo/native tokens that omit `azp` are accepted after signature verification (do not invent a mobile party URL).
- CORS (`CORS_ORIGIN`) applies to browsers (the Next.js app). Native Android/iOS clients do not use CORS.

## Commands (run from repo root)

```bash
pnpm install
pnpm mobile:android            # Boot, unlock, verify/install the development client, start Metro, open the app
pnpm mobile:android:build      # Same, but always rebuild (`pnpm mobile:android --rebuild` also works)
pnpm mobile:android:boot       # Boot, unlock, verify/install the client; do not start a second Metro
pnpm mobile:android:clean      # Delete generated native build output
pnpm dev:mobile                # Metro only
pnpm mobile:clear              # Metro only, with an empty cache
pnpm mobile:ios                # iOS development build (macOS only; other systems print the EAS command)
pnpm mobile:doctor             # Expo Doctor: dependency and config problems
pnpm mobile:eas:verify         # Check owner, project ID, and package IDs
pnpm mobile:eas:verify:remote  # Also require eas whoami and eas project:info
pnpm mobile:eas:preflight:preview     # Check the variables stored in the EAS preview environment
pnpm mobile:eas:preflight:production  # Check the variables stored in the EAS production environment
pnpm mobile:eas:preflight -- --profile preview  # Check the variables in the current shell instead
pnpm mobile:lint
pnpm mobile:typecheck
pnpm mobile:test
```

`pnpm dev` at the root also starts Metro together with api, web, and worker. It does **not** launch an emulator.

The app targets Android and iOS only. `react-native-maps` has no web build, and the web product is `apps/web`.

### Development build

The app contains native modules that Expo Go does not have (Clerk, maps), so it always runs in its own development build, `com.ringerlabs.surveymobile`. Expo Go is not used.

`pnpm mobile:android` is the supported Android command after a Windows restart. It finds the SDK, starts ADB if needed, boots an emulator when none is connected, waits until Android finishes Direct Boot unlock, then checks that the installed APK still handles `exp+mobile://expo-development-client/` and `surveyapp://sso-callback`. It rebuilds only when the package is missing, those intents do not resolve, native inputs changed, or you pass `--rebuild`. Later runs skip Gradle.

Do not press `a` in a Metro-only terminal while the emulator is still locked. After a reboot Android hides credential-encrypted apps until the first unlock, and Expo CLI reports that as `Activity not started, unable to resolve Intent` even when the APK is installed. `pnpm mobile:android` waits for that unlock and then opens the app itself.

If the script says that `android/` was generated for another package, regenerate the folder (it is not in Git):

```bash
pnpm --filter mobile exec expo prebuild --platform android --clean
```

If the device has a PIN, the script waits for you to unlock it. Android does not open apps before the first unlock after a boot.

#### Windows path limit

Windows build tools fail on paths of 260 characters and more, even with long paths enabled. With pnpm's nested `node_modules`, the C++ build of Reanimated alone needs about 310 characters below the repository root, so moving the repository to a shorter folder does not help. On Windows the script therefore always does the native build in a short folder:

- It copies the sources to `C:\mwa`, installs the versions from `pnpm-lock.yaml` with pnpm's flat `hoisted` layout, then builds and installs the APK. Metro still runs from this repository, so you edit code here as usual.
- The root env files with server secrets are not copied.
- Set `ANDROID_BUILD_ROOT` to use another folder of at most 12 characters. The script refuses a folder it did not create. The copy is safe to delete; the next build recreates it.

`expo run:android`, `gradlew` and Android Studio in this repository do not use the short folder. `plugins/with-windows-path-guard.js` stops them on Windows with a message that names the right command. To use Android Studio, open `C:\mwa\apps\mobile\android` after a build. The next build overwrites changes made there.

`pnpm mobile:android:clean` deletes generated build output, including `C:\mwa`. Use it after an interrupted build or when Gradle reports stale files. The next build then takes as long as the first one, about 25 minutes on the development PC.

#### Windows setup

| Tool        | Version and setting                                                                                                                               |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repository  | Any local folder, for example `C:\dev\mobile-web-apps`. Avoid OneDrive and other synced folders                                                   |
| Node, pnpm  | Node 24 or newer. `corepack enable` provides the pnpm version from `package.json`                                                                 |
| JDK         | 17, on `PATH` or in `JAVA_HOME`                                                                                                                   |
| Android SDK | `ANDROID_HOME` or `ANDROID_SDK_ROOT`, otherwise `%LOCALAPPDATA%\Android\Sdk`. Platform 36, build tools 36.0.0, NDK 27.1.12297006 and CMake 3.22.1 |
| Emulator    | One AVD. With several, choose one with `ANDROID_AVD=<name>`                                                                                       |
| Long paths  | `git config --global core.longpaths true`, and `LongPathsEnabled` = 1 in the registry. Git and Node need this; it does not lift the native limit  |

#### With `pnpm dev` already running

Run `pnpm mobile:android` in a second terminal. It finds the running Metro, waits for the boot and the unlock, verifies the development client, and opens the app on the emulator without starting a second Metro.

Do not press `a` in the Expo terminal while the device is starting. Expo waits only for the boot animation, not for the unlock, so it fails with `Activity not started, unable to resolve Intent`. After `pnpm mobile:android` reports that the device is ready, `a` works.

**Physical phone:** enable USB debugging, connect it, and run `pnpm mobile:android`. Metro uses the computer's LAN address, not localhost. The phone and computer must be on the same network, and Windows Firewall must allow ports 4000 and 8081. The emulator uses `adb reverse` and `http://localhost:8081` for Metro, and Nest stays at `http://10.0.2.2:4000`.

**iPhone from Windows:** `cd apps/mobile`, then `pnpm dlx eas-cli build --profile development --platform ios`. This needs Expo and Apple developer accounts.

### Emulator stuck / offline recovery

```powershell
taskkill /F /IM qemu-system-x86_64.exe
taskkill /F /IM emulator.exe
adb kill-server
adb start-server
adb devices
pnpm mobile:android
```

If it keeps failing: Android Studio → Device Manager → **Cold Boot Now** or **Wipe Data**.

## Layout

```
src/app/                 # Expo Router only (thin screens)
src/features/auth/
  session/               # AppSessionProvider + profile gate
  hooks/                 # sign-in / sign-up / forgot / Google
  ui/                    # AuthBrandHeader, AuthScreenShell
  lib/                   # clerk-errors
src/features/home/       # Admin / survey role home shells
src/components/ui/       # Screen, Button, TextField, StatusView
src/theme/               # colors, spacing, typography
src/lib/                 # env helpers
src/services/api/        # Nest HTTP client + resources
src/services/auth/       # ClerkProvider + token cache
src/types/               # profile / role helpers
```

Auth uses `@clerk/expo` (Core 3). Custom email flows use `@clerk/expo/legacy` hooks for stable `create` / `setActive` APIs.

Business logic belongs in features/services/hooks — not in route files.
