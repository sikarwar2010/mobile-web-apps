# Mobile redesign: delivery report

29 December 2026, branch `fix/repo-stabilization`. Nothing is committed, pushed or deployed.

## Summary

The mobile app is redesigned and works end to end against the real API and PostgreSQL on an Android emulator. That covers a full survey done offline, sync, QC return, correction, resubmission and approval.

Before a release:

1. **Decide on the migration `20261228053457_apps_migration`.** It fails the repository's own guard, so CI will fail too. See issue 1.
2. **Test sign-in with real Clerk.** The emulator runs used a stand-in for Clerk.
3. **Test on a physical Android phone and on iOS.** Neither was available.

## 1. Issue audit

37 issues found: 33 fixed, 4 left open for you.

### Open

| #   | Severity | Issue                                                                                                                                                                                                                                                                          | What is needed                                                                |
| --- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| 1   | High     | The untracked migration `20261228053457_apps_migration` drops `survey_audits.createdAt` and four trigram search indexes. `pnpm verify:migrations` fails on it. The app reads `changedAt`, so history still works, but the column's data is lost and survey search gets slower. | Your decision. I did not edit it. It applied cleanly to a throwaway database. |
| 2   | Medium   | `/users/stats` leaves out pending users with no area when the admin is limited to an area. Mobile now counts from the user list. The web admin page still uses this number.                                                                                                    | An API or web change, outside this scope.                                     |
| 3   | Low      | `ringerlabs-logo-zip-file.zip` was not found. The app shows the SDV EduTech logo and the text "Powered by RingerLabs Technologies".                                                                                                                                            | Send the logo file.                                                           |
| 4   | Low      | The production display name in `app.config.ts` is still "mobile".                                                                                                                                                                                                              | Your choice of name.                                                          |

### Fixed: security, data and sync

| #   | Severity | Issue and cause                                                                       | Fix                                                     | Checked by          |
| --- | -------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------- |
| 5   | High     | The first person to sign in could become ADMIN in production.                         | Blocked in production in `role-provisioning.service.ts` | API tests           |
| 6   | High     | A queued submission could go without its unsent field changes.                        | Fields are always sent first (`sync-survey.ts`)         | New tests           |
| 7   | High     | A conflict on a queued submission locked the form, so it could not be resolved.       | A refused submission unlocks the form                   | New tests, emulator |
| 8   | High     | An owner who was typed but not saved was refused as "missing" on Continue.            | Continue saves the owner first                          | Emulator            |
| 9   | High     | No offline queue or conflict handling.                                                | New `features/surveys/offline`                          | Tests, emulator     |
| 10  | High     | Floors could be created twice, or fail to delete.                                     | Queued changes are matched against server rows          | Tests, emulator     |
| 11  | High     | PIN codes, wards and nine option lists were missing offline until opened once online. | Loaded in advance for surveyors                         | Emulator            |
| 12  | High     | GPS failed in airplane mode because of the library's settings prompt.                 | Prompt turned off (`GpsStep.tsx`)                       | Emulator            |
| 13  | Medium   | The offline copy was older than the saved data and caused false conflicts.            | Every save updates the copy                             | Emulator            |
| 14  | Medium   | Capturing GPS again at the same point counted as a conflict.                          | A GPS reading is compared as one value                  | New test            |
| 15  | Medium   | An open form did not restart its queue on reconnect or after a conflict.              | It now resumes by itself                                | Emulator            |
| 16  | Medium   | Requests had no cancellation, clear timeouts or request IDs.                          | Rebuilt API client                                      | Tests               |
| 17  | Medium   | Switching account could cause an endless redirect.                                    | One shared `HomeRedirect`                               | Emulator            |

### Fixed: workflow

| #   | Severity | Issue                                                                          | Checked by                                    |
| --- | -------- | ------------------------------------------------------------------------------ | --------------------------------------------- |
| 18  | High     | The admin area was a placeholder.                                              | Emulator                                      |
| 19  | High     | There was no way to approve, return or see the history of a survey.            | Emulator                                      |
| 20  | High     | No tabs, profile or sign-out.                                                  | Emulator                                      |
| 21  | High     | After a return, the survey still showed "Under QC".                            | Emulator                                      |
| 22  | High     | Links to the sections QC flagged did nothing, or opened the wrong step.        | Emulator                                      |
| 23  | Medium   | Survey history showed no dates.                                                | Emulator                                      |
| 24  | Medium   | Access requests showed 0 while the list had 1.                                 | Emulator                                      |
| 25  | Medium   | Dashboard numbers did not match the lists they open.                           | Tests, emulator                               |
| 26  | Medium   | Search missed co-owners and parcel numbers.                                    | API tests                                     |
| 27  | Medium   | Long option lists could not be searched.                                       | Emulator                                      |
| 28  | Medium   | A reopened draft started at step 1. It now opens at the first unfinished step. | Emulator                                      |
| 29  | Low      | Home offered to continue a survey already queued, with two notices for it.     | Code only; final layout not re-tested offline |
| 30  | Low      | Two routes showed the same list.                                               | Type check                                    |

### Fixed: display and language

| #   | Severity | Issue                                                                       | Checked by             |
| --- | -------- | --------------------------------------------------------------------------- | ---------------------- |
| 31  | Medium   | Small touch targets and weak contrast.                                      | Emulator               |
| 32  | Medium   | Tab labels were cut off with large system text.                             | Emulator at 150%       |
| 33  | Medium   | Android cut the last letter or word of Hindi text.                          | Emulator               |
| 34  | Medium   | Some screens had missing Hindi. A test now fails when screen text has none. | New test               |
| 35  | Low      | Property IDs broke across two lines beside long badges.                     | Emulator               |
| 36  | Low      | Dates used the US format, and some messages were written for developers.    | Emulator               |
| 37  | Low      | Expo packages were behind their expected patch versions.                    | `expo install --check` |

## 2. Screens

| Area              | Screens                                                                             |
| ----------------- | ----------------------------------------------------------------------------------- |
| Sign-in           | Sign in, create account with role request, verify code, forgot password, SSO return |
| Account           | Waiting for approval, disabled, profile, inbox, about                               |
| Surveyor          | Home, surveys, new survey, 10-step form, survey detail                              |
| Supervisor and QC | Home, reviews, team, survey detail, return for correction                           |
| Admin             | Home, approvals, users, user detail, role and area, reports, more                   |
| Admin settings    | Assessment years, districts, ULBs, wards, PIN codes, master data, entries           |

## 3. Screenshots

The "before" images come from your zip, using only screens without personal data. The "after" images were taken during testing, so a few show small wording or badge layouts that were improved later.

![Sign-in before and after](before-after-sign-in.jpg)
![Survey form before and after](before-after-survey-form.jpg)
![Reports before and after](before-after-reports.jpg)
![Surveyor](surveyor.jpg)
![Offline work, conflict and sign-out](offline.jpg)
![Supervisor](supervisor.jpg)
![Admin](admin.jpg)
![Hindi](hindi.jpg)

## 4. Structure

| Path in `apps/mobile/src`                    | Holds                                                     |
| -------------------------------------------- | --------------------------------------------------------- |
| `theme/tokens.ts`                            | Colours, type, spacing and touch size                     |
| `components/ui`                              | Shared components                                         |
| `features/surveys`                           | Form, lists, review, and `offline` for the queue and sync |
| `features/admin`, `inbox`, `account`, `auth` | One folder per area                                       |
| `lib/i18n`                                   | English and Hindi                                         |
| `lib/network`, `lib/storage`                 | Connection state and storage kept per account             |
| `services/api`                               | API client                                                |

## 5. Changed files

The working tree also holds your earlier uncommitted work, so `git status` lists more than this redesign.

- **Mobile:** most of `apps/mobile/src`. The old `admin.tsx`, `survey.tsx`, `surveys/[id].tsx` and `surveys/list.tsx` are replaced by route folders. `expo-network` and `@expo/vector-icons` were added.
- **API:** `role-provisioning.service.ts` (issue 5), `surveys.repository.ts` (issue 26), their tests, and a startup warning in `main.ts`.
- **Docs:** `architecture.md`, `deployment.md` and this folder.

No survey field, tax formula, API contract, package identifier or redirect scheme was changed. The web portal was not redesigned.

## 6. Prisma

I made no schema change and no migration. All 28 migrations, including the one in issue 1, applied to an empty throwaway database.

## 7. Security

- The API still decides every role and permission. The app only hides what a user cannot do.
- Unsynced work stays with the account that made it. A second account on the same phone did not see it and did not send it. It synced after the first account signed in again.
- Sign-out warns about unsynced surveys.
- No server secret or S3 credential is in the app.

## 8. Test results

| Check                                                                     | Result                          |
| ------------------------------------------------------------------------- | ------------------------------- |
| `turbo run db:generate lint typecheck test build` for the whole workspace | 35 of 35 tasks passed, no cache |
| Mobile tests                                                              | 207 of 207 (171 at the start)   |
| API tests                                                                 | 568 of 568 (565 at the start)   |
| Web, validation, ETL and Excel tests                                      | 18, 61, 48 and 19, all passed   |
| `pnpm verify:dev`                                                         | 6 of 6                          |
| `expo install --check`                                                    | Up to date                      |
| `expo-doctor`                                                             | 21 of 21                        |
| `pnpm install --frozen-lockfile`                                          | Passed earlier in this work     |
| `pnpm verify:migrations`                                                  | **Failed**, see issue 1         |

## 9. Emulator results

Android emulator, 720 × 1600, with the real API, PostgreSQL (PGlite) and a local photo store.

| Flow                                                                        | Result                                   |
| --------------------------------------------------------------------------- | ---------------------------------------- |
| Role request, admin approval with area, surveyor home                       | Passed                                   |
| Whole survey offline: owner, address, tax, floor, services, GPS, two photos | Passed                                   |
| Conflict shown and cleared, photos uploaded, survey submitted               | Passed                                   |
| QC return with remarks, correction, resubmission, approval                  | Passed; every step is in the audit trail |
| New survey created offline, app killed, then reconnected                    | One survey on the server, no loss        |
| GPS permission refused, then allowed                                        | Passed                                   |
| Hindi, and text at 150%                                                     | Passed                                   |

In the conflict test, the two readings were the same point, so the new GPS rule cleared the conflict. The "Keep my values" and "Use server values" buttons were shown but not pressed.

## 10. Builds

- Android debug APK (x86_64): built earlier in this work. No native package has changed since.
- Android production JavaScript bundle: built after the final change.
- API, web and worker: built.
- On Windows, the native build fails inside this folder because paths exceed 260 characters. I built from a short path. EAS and Linux builds do not have this limit.

## 11. Not tested

- Real Clerk: password, email code, Google sign-in, password reset and session expiry.
- iOS, a physical phone, and a signed release build.
- Real S3 or MinIO storage, and a slow or unstable mobile network.
- Performance on a low-cost phone.
- The API end-to-end suite (`test:e2e`).
- Admin settings screens were opened, but no records were added or edited in the final round.
- Hindi wording has not been checked by a native speaker.
- No Maestro tests were written.

While setting up, I briefly used your `Pixel_9` emulator by mistake and undid the change. Later work used a separate, disposable emulator.

## 12. Release steps

1. Settle issue 1, then confirm `pnpm verify:migrations` passes.
2. Deploy the API first as described in [deployment.md](../deployment.md). The current app keeps working with it.
3. Set `EXPO_PUBLIC_API_URL` (HTTPS) and `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` in EAS. Never put a Clerk secret key there.
4. Build a preview with EAS and test the items in section 11 on a real phone.
5. Build for production and submit to the store.
