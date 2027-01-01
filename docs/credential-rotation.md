# Credential rotation

Removing a secret from Git does not revoke it. Anyone who copied the repository, a build log, or an old image can still use a leaked value until the issuer invalidates it.

Do not commit real keys. Do not rewrite Git history or change repository visibility without an administrator decision. Clerk `sk_test_` / `sk_live_` values can be reported by GitHub as Stripe keys; rotate them the same way. Environment placement for local, EAS, and production is in [environment secrets](environment-secrets.md).

## Google Maps keys

A real key was committed in `.env.example` (commit `e9a671b`) and older keys are also in the history of this public repository. Treat them as known to everyone: replace them, then delete them in Google Cloud Console. Setup and restrictions: [Google sign-in and Maps](google-sign-in-and-maps.md).

1. Open [Google Cloud Console → APIs & Services → Credentials](https://console.cloud.google.com/apis/credentials).
2. Create three restricted keys, or rotate the existing key and then split it:
   - **Web:** `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`. Application restriction: HTTP referrers for the admin origins (`https://survey.ringerlabs.com/*` and local `http://localhost:3000/*` only in a non-production project). API restriction: Maps JavaScript API and the Static Maps API used by demand notices.
   - **Android:** `EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY`. Application restriction: Android apps. Package name `com.ringerlabs.surveymobile` plus the SHA-1 of the signing certificate used for that build (debug, preview, and production certificates if they differ). API restriction: Maps SDK for Android.
   - **iOS:** `EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY`. Application restriction: iOS apps. Bundle ID `com.ringerlabs.surveymobile`. API restriction: Maps SDK for iOS.
3. Put the new values only in the matching environment (Dokploy, EAS, local `.env.development` / `apps/mobile/.env`). Rebuild web and mobile so the public keys are compiled in.
4. Confirm the old key is unused, then delete or disable it in Google Cloud Console.

`EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` remains a fallback when a platform key is unset. Prefer the split keys in every non-local build.

## ULB API keys

`ulbs.repository.ts` stores a hash, never the raw key. Rotation:

1. An administrator with ULB write access issues a new key from the ULB screen (or the existing rotate endpoint).
2. Give the new key to the ULB integration over a private channel.
3. Revoke the previous key after the integration has switched.
4. Confirm the old key returns 401 on `v1/portal/*`.

Do not paste ULB keys into tickets, screenshots, or this repository.

## Photo, print, and metrics secrets

| Secret                                       | Used by                         | Rotate by                                                                                                           |
| -------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `PHOTO_ACCESS_TOKEN_SECRET`                  | HMAC Excel photo links          | Set a new value on API and worker, then redeploy. Old Excel links stop working.                                     |
| `DEMAND_NOTICE_PRINT_SECRET`                 | Demand-notice print tokens      | Same value on API and worker. Rotate both together.                                                                 |
| `METRICS_BEARER_TOKEN`                       | Prometheus scrape of `/metrics` | Update the API, worker, and the Prometheus `credentials_file`. Public Traefik already refuses `/metrics`.           |
| `CLERK_SECRET_KEY` / optional webhook secret | Session verification            | Rotate in the Clerk Dashboard, then update Dokploy. Keep `PORTAL_CLERK_SECRET_KEY` distinct. Webhooks are optional. |

## Historical logs

Request logs redact Authorization, cookies, `x-api-key`, and `?token=` values. Older logs written before that change may still contain credentials.

Do **not** delete historical logs without administrator approval. If a review finds live secrets, rotate those secrets first, then retain or purge logs according to the retention policy.
