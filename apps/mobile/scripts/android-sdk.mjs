import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Resolve the Android SDK without requiring a machine-specific ANDROID_HOME.
 * ANDROID_HOME wins, then ANDROID_SDK_ROOT, then the platform default install folder.
 */
export function resolveSdkRoot({
  env = process.env,
  platform = process.platform,
  homedir = os.homedir(),
  localAppData = env.LOCALAPPDATA,
  existsSync: exists = existsSync,
} = {}) {
  const fromEnv = (env.ANDROID_HOME || env.ANDROID_SDK_ROOT || "").trim();
  if (fromEnv) return fromEnv;

  const candidates = [];
  if (platform === "win32" && localAppData) {
    candidates.push(path.win32.join(localAppData, "Android", "Sdk"));
  } else if (platform === "darwin") {
    candidates.push(path.posix.join(homedir, "Library", "Android", "sdk"));
  } else {
    candidates.push(path.posix.join(homedir, "Android", "Sdk"));
  }

  return candidates.find((candidate) => exists(candidate)) ?? "";
}

export function javaMajorVersion(output) {
  const legacy = /version "1\.(\d+)/.exec(output);
  if (legacy) return Number.parseInt(legacy[1], 10);
  const modern = /version "(\d+)/.exec(output);
  if (modern) return Number.parseInt(modern[1], 10);
  return null;
}

export function sdkExecutable(name, platform = process.platform) {
  return platform === "win32" ? `${name}.exe` : name;
}
