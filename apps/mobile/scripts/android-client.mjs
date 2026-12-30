import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export const ANDROID_PACKAGE = "com.sdvedutech.surveymobile";
export const CLERK_SCHEME = "surveyapp";

const NATIVE_ENV_KEYS = [
  "APP_ENV",
  "EAS_BUILD_PROFILE",
  "EXPO_PUBLIC_API_URL",
  "EXPO_PUBLIC_GOOGLE_MAPS_API_KEY",
  "EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY",
  "EXPO_PUBLIC_GOOGLE_MAPS_IOS_API_KEY",
];

const NATIVE_RELATIVE_FILES = [
  "package.json",
  "app.config.ts",
  "eas.json",
  "assets/logo.png",
  "assets/images/icon.png",
  "assets/images/splash-icon.png",
  "assets/images/android-icon-foreground.png",
  "assets/images/android-icon-background.png",
  "assets/images/android-icon-monochrome.png",
  "assets/images/favicon.png",
];

export function clerkCallbackUri() {
  return `${CLERK_SCHEME}://sso-callback`;
}

export function developmentClientUrl({ scheme, packagerUrl }) {
  return `${scheme}://expo-development-client/?url=${encodeURIComponent(packagerUrl)}`;
}

export function wantsForcedRebuild(argv) {
  return argv.includes("--build") || argv.includes("--rebuild");
}

export function shouldRebuildClient({ force, installed, intentOk, stamp, fingerprint }) {
  if (force || !installed || !intentOk) return true;
  // A missing stamp is recorded after the installed client is verified. Do not rebuild solely for that.
  if (!stamp) return false;
  return stamp !== fingerprint;
}

function hashPath(hash, label, file) {
  hash.update(label);
  if (existsSync(file) && statSync(file).isFile()) {
    hash.update(readFileSync(file));
  }
}

function hashDirectory(hash, label, folder) {
  if (!existsSync(folder) || !statSync(folder).isDirectory()) return;
  const entries = readdirSync(folder, { recursive: true })
    .map((entry) => String(entry).replaceAll("\\", "/"))
    .sort();
  for (const relative of entries) {
    const file = path.join(folder, relative);
    if (!statSync(file).isFile()) continue;
    hashPath(hash, `${label}/${relative}`, file);
  }
}

/** Hash native inputs so a later launch rebuilds only when the installed APK would be stale. */
export function nativeFingerprint({ mobileRoot, repoRoot, env = process.env }) {
  const hash = createHash("sha256");
  for (const relative of NATIVE_RELATIVE_FILES) {
    hashPath(hash, relative, path.join(mobileRoot, relative));
  }
  hashDirectory(hash, "plugins", path.join(mobileRoot, "plugins"));
  hashPath(hash, "pnpm-lock.yaml", path.join(repoRoot, "pnpm-lock.yaml"));
  for (const key of NATIVE_ENV_KEYS) {
    hash.update(`${key}=${env[key] ?? ""}`);
  }
  return hash.digest("hex");
}

export function developmentClientStampPath(mobileRoot, serial) {
  const safeSerial = serial.replace(/[^A-Za-z0-9_.-]/g, "_");
  return path.join(mobileRoot, ".expo", `android-development-client-${safeSerial}.json`);
}
