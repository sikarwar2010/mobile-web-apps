// The package is defined by app.config.ts; Expo generates exp+<slug> for dev builds.
// Do not change surveyapp://, which is the existing Clerk OAuth callback scheme.
export const ANDROID_PACKAGE = "com.sdvedutech.surveymobile";
export const DEV_CLIENT_URI = "exp+mobile://expo-development-client/";

export function resolvesDevClient({ status, stdout }) {
  return status === 0 && stdout.split(/\r?\n/).some(
    (line) => line.trim().startsWith(ANDROID_PACKAGE + "/"),
  );
}

// A booted emulator is not evidence that a native development client is installed.
// Only persist the build fingerprint after Android confirms the correct intent handler.
export function ensureDevClient({ canResolve, fingerprint, readStamp, force, buildAndInstall, writeStamp }) {
  if (!force && canResolve() && readStamp() === fingerprint()) return false;
  buildAndInstall();
  if (!canResolve()) {
    throw new Error("Installed APK cannot handle exp+mobile://expo-development-client/. Verify the development manifest and rebuild with pnpm mobile:android --rebuild. Metro has not been started.");
  }
  writeStamp(fingerprint());
  return true;
}
