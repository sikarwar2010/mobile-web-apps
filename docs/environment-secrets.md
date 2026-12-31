# Environment variables and secrets

This page is the operator guide for local development, staging, EAS, and production. It contains no live credential values.

Templates in Git must use empty values or obvious placeholders (`REPLACE_ME`, `CHANGE_ME`, `pk_test_REPLACE_ME`). Real values belong in gitignored local files, Dokploy, EAS, or GitHub Actions secrets.

## What this application uses

The GIS survey stack uses Clerk, Postgres, Redis, MinIO or S3, optional Google Maps, and Expo/EAS. It does **not** use Stripe. Clerk secret keys start with `sk_test_` or `sk_live_`, which GitHub push protection can report as a Stripe API key. Treat any `sk_*` value in Git as a leaked Clerk (or Stripe) secret and rotate it.

| Surface                   | Where values live                              | Never commit                               |
| ------------------------- | ---------------------------------------------- | ------------------------------------------ |
| Local API / worker / web  | `.env.development`, `.env.local`, `.env`       | those files                                |
| Local mobile              | `apps/mobile/.env`, `apps/mobile/.env.local`   | those files                                |
| Staging / preview         | EAS environment `preview`, Dokploy or host env | exported `.env.production`                 |
| Production web/API/worker | Dokploy Environment UI                         | `deploy/env/*.env` copies with real values |
| Production mobile         | EAS environment `production`                   | `EXPO_TOKEN`, keystores                    |
| GitHub Actions            | repository secrets (`EXPO_TOKEN`)              | workflow files with token values           |

## Local development

1. Copy `.env.example` to `.env.development`.
2. Fill Clerk **test** keys from the Clerk Dashboard. Keep `pk_test_` with `sk_test_`.
3. Copy `deploy/env/mobile.env.example` to `apps/mobile/.env` and set only `EXPO_PUBLIC_*` values.
4. Start Compose (`docker compose up -d`) and then `pnpm dev`.

`.env.development` may contain local secrets. It is gitignored. Do not copy those values back into `.env.example`.

Local Compose defaults (`postgres` / `minioadmin`) are for a loopback database only. Do not reuse them in staging or production.

## Staging and preview

- Web/API/worker: set the same names as `deploy/env/*.env.example` on the staging host. Use a dedicated Clerk instance or at least dedicated keys.
- Mobile preview builds read EAS environment `preview`. Gitignored `.env` files are not uploaded to EAS.
- Preview API URLs must be HTTPS. Do not ship a production Clerk live key with a development API, or the reverse.

## EAS

Set these names in EAS environments `development`, `preview`, and `production`:

- `EXPO_PUBLIC_API_URL`
- `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY`
- `EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY`
- `EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY`
- `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` (optional fallback)

Authenticate local CLI with `eas login` or a Windows user `EXPO_TOKEN`. GitHub Actions uses the repository secret `EXPO_TOKEN`. Never commit the token, `*.jks`, `*.keystore`, or Play/App Store signing files. EAS stores Android signing credentials; keep a private backup outside Git.

## Production

1. Paste `deploy/env/dokploy.compose.env.example` into Dokploy and replace every `REPLACE_ME_*` value.
2. Use `sk_live_` / `pk_live_` from the production Clerk instance.
3. Keep `PORTAL_CLERK_SECRET_KEY` different from `CLERK_SECRET_KEY`.
4. Generate long random values for `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `MINIO_ROOT_PASSWORD`, `DEMAND_NOTICE_PRINT_SECRET`, `PHOTO_ACCESS_TOKEN_SECRET`, and `METRICS_BEARER_TOKEN`.
5. Rebuild the web image after changing `NEXT_PUBLIC_*` values. They are baked in at build time.

## Rotation

Removing a value from a later commit does not revoke it. If a real key was committed, pushed, or included in a rejected GitHub push, rotate it at the issuer:

- Clerk Dashboard: roll `CLERK_SECRET_KEY` and, if webhooks are enabled, the webhook signing secret; update Dokploy and local gitignored files.
- Google Cloud Console: rotate Maps keys and apply HTTP-referrer / Android / iOS restrictions.
- Expo: revoke a leaked `EXPO_TOKEN`.
- GitHub: revoke a leaked personal access token.
- Database, Redis, MinIO: change passwords on the host and update Dokploy.

See also [credential rotation](credential-rotation.md) and [security hardening](security-hardening.md).

## Scanning

Pre-commit runs `node ./scripts/ops/scan-secrets.mjs --staged` and Gitleaks when the `gitleaks` binary is installed. GitHub Actions runs Gitleaks plus `node ./scripts/ops/scan-secrets.mjs`. The Gitleaks config uses the 8.24 `[allowlist]` table so CI fakes and placeholders are ignored. Known historical findings already on `origin/main` are listed in `.gitleaksignore` so CI can fail on new leaks without rewriting shared history. Those historical credentials still need issuer-side rotation.

```bash
pnpm verify:secrets
```

Do not disable GitHub secret scanning or push protection. If a push is blocked, remove the secret from the unpublished commits, rotate the credential, and push a clean history. Do not use `--no-verify` to skip the hook.
