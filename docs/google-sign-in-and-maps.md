# Google sign-in and Google Maps setup

Clerk checks who someone is. The NestJS API decides what they may do. Signing in with Google never grants a role: a new account has no access until an administrator approves it. Webhooks are not needed.

## How sign-in works

- **Web:** `/sign-in` and `/sign-up` show Clerk's own forms. The Google button appears by itself once Google is on in Clerk. There is no switch for it in the code.
- **Mobile:** the app opens Google in the system browser with `useSSO` and returns through `surveyapp://sso-callback`. If Android closed the app in the meantime, that screen finishes the sign-in from the link. A code for a new phone or for two-step verification is asked for in the app.
- **First sign-in:** the API creates one PostgreSQL user per Clerk user. Signing in again reuses it. The person asks for Surveyor or Supervisor; an administrator approves the role and assigns the area.

## Clerk Dashboard (production instance)

1. **SSO connections → Add connection → For all users → Google.** Turn on sign-up and sign-in, then **Use custom credentials**. Production does not work with Clerk's shared ones.
2. Copy the **Authorized redirect URI** shown there. It should be `https://clerk.survey.ringerlabs.com/v1/oauth_callback`.
3. Paste the client ID and client secret from Google. They live only in Clerk, never in this repository, Dokploy or EAS.
4. **Native applications:** keep the Native API on and add `surveyapp://sso-callback` to the allowlist for mobile SSO redirects.
5. Keep email and password on, as the other way in.

## Google Cloud: OAuth client

1. **OAuth consent screen:** external, with the app name, support email, `ringerlabs.com` as authorized domain, and a privacy policy link. Scopes: `openid`, `email`, `profile`.
2. **Publish the app.** In testing mode only listed test users can sign in.
3. **Credentials → OAuth client ID → Web application.** The mobile app uses this one too, because it signs in through the browser.
   - Authorized JavaScript origin: `https://survey.ringerlabs.com`
   - Authorized redirect URI: the one from Clerk

## Check the settings

`pnpm verify:google-signin` starts a sign-in the way the website and the app do and names the setting to fix. It needs no key and no account. Releases and production EAS builds run it too. The state on 2 January 2027 is in the [Google sign-in report](google-auth-report.md).

## Google Cloud: Maps keys

Turn on billing, set a daily quota and a budget alert, and create one key per client. These keys can be read from the website and the app, so the restrictions are what protects them.

| Variable                                  | Application restriction                                                                                                                            | API restriction                      |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`         | Websites: `https://survey.ringerlabs.com/*`                                                                                                        | Maps JavaScript API, Maps Static API |
| `EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY` | Android apps: `com.ringerlabs.surveymobile` with the SHA-1 of the EAS certificate, and of the Play app-signing certificate once the app is in Play | Maps SDK for Android                 |
| `EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY`     | iOS apps: `com.ringerlabs.surveymobile`                                                                                                            | Maps SDK for iOS                     |

The Static Maps API draws the map on demand notices. Places, Geocoding and the Maps Embed API are not used, so leave them off. Use a separate key for `http://localhost:3000/*`.

`eas credentials --platform android` shows the SHA-1. Do not create a new keystore for this.

## Where the values go

- **Web:** `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` in Dokploy. It is compiled into the site, so rebuild the web image after a change. `scripts/ops/validate-dokploy-env.mjs` rejects a value that is not a Google key.
- **Mobile:** the two `EXPO_PUBLIC_…` keys in the EAS environments `preview` and `production`. Build again after a change. The build stops when a value is not a Google key, and only warns when it is missing.

Check the web key for the real site with `pnpm verify:google-maps-key -- --referer https://survey.ringerlabs.com/`, then open a survey that has GPS coordinates.

## When a map does not show

The coordinates and the "Open in Google Maps" link stay usable in every case.

- **"Google Maps refused this website":** website restriction, API restriction or billing. The browser console names the exact error.
- **"The map is not set up for this website":** the web image was built without the key.
- **Mobile shows no preview:** the build has no key for that platform.
- **Mobile says the map could not load:** usually the package name or SHA-1 on the Android key does not match the installed build.

Maps need a connection. The app has no offline map tiles. Capturing and saving a GPS position works offline.
