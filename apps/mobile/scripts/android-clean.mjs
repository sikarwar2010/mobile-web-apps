/**
 * Delete generated native Android build output, for example after a failed or interrupted build.
 * Only generated folders go: android/, the build and .cxx folders of the linked native modules, and the short
 * build folder of android.mjs. Installed packages, env files, the emulator and the global Gradle cache stay.
 * The next build recreates everything, so it takes as long as a first build.
 */
import { execSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import path from "node:path";
import windowsBuildMirror from "../plugins/windows-build-mirror.js";
import { MOBILE_ROOT, REPO_ROOT, SHORT_BUILD_ROOT } from "./android-paths.mjs";

const { MIRROR_MARKER } = windowsBuildMirror;

function autolinking(command) {
  const stdout = execSync(`pnpm exec expo-modules-autolinking ${command} --platform android --json`, {
    cwd: MOBILE_ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(stdout.slice(stdout.indexOf("{")));
}

function nativeModuleFolders() {
  const reactNative = Object.values(autolinking("react-native-config").dependencies);
  const expo = autolinking("resolve").modules;
  return new Set([
    ...reactNative.flatMap((dependency) => dependency.platforms?.android?.sourceDir ?? []),
    ...expo.flatMap((module) => (module.projects ?? []).map((project) => project.sourceDir)),
  ]);
}

const targets = [path.join(MOBILE_ROOT, "android")];
for (const folder of nativeModuleFolders()) {
  const relative = path.relative(REPO_ROOT, folder);
  if (relative.startsWith("..") || path.isAbsolute(relative)) continue;
  targets.push(path.join(folder, "build"), path.join(folder, ".cxx"));
}
if (process.platform === "win32" && existsSync(path.join(SHORT_BUILD_ROOT, MIRROR_MARKER))) {
  targets.push(SHORT_BUILD_ROOT);
}

let failed = false;
let removed = 0;
for (const target of targets.filter((folder) => existsSync(folder))) {
  try {
    rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 });
    removed += 1;
    console.log(`[android] Removed ${target}`);
  } catch (error) {
    failed = true;
    console.error(`[android] Could not remove ${target}: ${error instanceof Error ? error.message : error}`);
  }
}
if (failed) {
  console.error("[android] A running build or Gradle daemon holds these files. Stop it, then run the command again.");
  process.exit(1);
}
console.log(`[android] Removed ${removed} generated folder(s). Rebuild with: pnpm mobile:android:build`);
