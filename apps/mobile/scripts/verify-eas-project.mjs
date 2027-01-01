#!/usr/bin/env node
/**
 * Pre-build guard for the linked Expo / EAS project.
 *
 * Config checks never print tokens or credential material.
 * Pass --remote to also require `eas whoami` and `eas project:info`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const EXPECTED_EAS_OWNER = "sikarwar2010";
export const EXPECTED_EAS_PROJECT_ID = "53453590-e236-449b-bb48-4a79c575ed2d";
export const EXPECTED_ANDROID_PACKAGE = "com.ringerlabs.surveymobile";
export const EXPECTED_IOS_BUNDLE = "com.ringerlabs.surveymobile";
export const EXPECTED_SLUG = "mobile";
export const EXPECTED_SCHEME = "surveyapp";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const MOBILE_ROOT = path.resolve(SCRIPT_DIR, "..");
const REPO_ROOT = path.resolve(MOBILE_ROOT, "../..");

function fail(message) {
  console.error(`EAS project verification failed: ${message}`);
  process.exitCode = 1;
}

function readText(filePath) {
  return readFileSync(filePath, "utf8");
}

function matchQuoted(source, key) {
  const pattern = new RegExp(`${key}\\s*:\\s*["']([^"']+)["']`);
  const match = source.match(pattern);
  return match?.[1] ?? "";
}

export function readMobileAppConfig(mobileRoot = MOBILE_ROOT) {
  const configPath = path.join(mobileRoot, "app.config.ts");
  if (!existsSync(configPath)) {
    throw new Error(`Missing ${configPath}`);
  }
  const source = readText(configPath);
  return {
    owner: matchQuoted(source, "owner"),
    slug: matchQuoted(source, "slug"),
    androidPackage: matchQuoted(source, "package"),
    iosBundle: matchQuoted(source, "bundleIdentifier"),
    projectId: matchQuoted(source, "projectId"),
    scheme: matchQuoted(source, "scheme"),
  };
}

export function readBuildProfile(profile, mobileRoot = MOBILE_ROOT) {
  const easPath = path.join(mobileRoot, "eas.json");
  if (!existsSync(easPath)) {
    throw new Error(`Missing ${easPath}`);
  }
  const parsed = JSON.parse(readText(easPath));
  return parsed?.build?.[profile] ?? null;
}

export function readPreviewProfile(mobileRoot = MOBILE_ROOT) {
  return readBuildProfile("preview", mobileRoot);
}

export function collectConfigErrors({
  repoRoot = REPO_ROOT,
  mobileRoot = MOBILE_ROOT,
} = {}) {
  const errors = [];

  for (const leftover of ["app.json", "eas.json"]) {
    if (existsSync(path.join(repoRoot, leftover))) {
      errors.push(`Remove leftover repo-root ${leftover}; EAS must run from apps/mobile.`);
    }
  }

  const config = readMobileAppConfig(mobileRoot);
  if (config.owner !== EXPECTED_EAS_OWNER) {
    errors.push(`owner must be "${EXPECTED_EAS_OWNER}" (got "${config.owner || "unset"}").`);
  }
  if (config.slug !== EXPECTED_SLUG) {
    errors.push(`slug must be "${EXPECTED_SLUG}" (got "${config.slug || "unset"}").`);
  }
  if (config.scheme !== EXPECTED_SCHEME) {
    errors.push(`scheme must be "${EXPECTED_SCHEME}" (got "${config.scheme || "unset"}").`);
  }
  if (config.androidPackage !== EXPECTED_ANDROID_PACKAGE) {
    errors.push(
      `android.package must be "${EXPECTED_ANDROID_PACKAGE}" (got "${config.androidPackage || "unset"}").`,
    );
  }
  if (config.iosBundle !== EXPECTED_IOS_BUNDLE) {
    errors.push(
      `ios.bundleIdentifier must be "${EXPECTED_IOS_BUNDLE}" (got "${config.iosBundle || "unset"}").`,
    );
  }
  if (!config.projectId) {
    errors.push("extra.eas.projectId is missing.");
  } else if (config.projectId !== EXPECTED_EAS_PROJECT_ID) {
    errors.push(
      `extra.eas.projectId must be the verified project ID ${EXPECTED_EAS_PROJECT_ID} (got "${config.projectId}").`,
    );
  }

  const preview = readPreviewProfile(mobileRoot);
  if (!preview) {
    errors.push("eas.json is missing the preview build profile.");
  } else {
    if (preview.distribution !== "internal") {
      errors.push('preview.distribution must be "internal".');
    }
    if (preview.environment !== "preview") {
      errors.push('preview.environment must be "preview".');
    }
    if (preview.android?.buildType !== "apk") {
      errors.push('preview.android.buildType must be "apk".');
    }
  }

  const production = readBuildProfile("production", mobileRoot);
  if (!production) {
    errors.push("eas.json is missing the production build profile.");
  } else if (production.environment !== "production") {
    errors.push('production.environment must be "production".');
  }

  return errors;
}

function runEas(args, cwd) {
  const result = spawnSync("eas", args, {
    cwd,
    encoding: "utf8",
    shell: process.platform === "win32",
    env: process.env,
  });
  return {
    status: result.status ?? 1,
    stdout: (result.stdout ?? "").trim(),
    stderr: (result.stderr ?? "").trim(),
  };
}

function parseWhoami(stdout) {
  const firstLine = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0 && !line.startsWith("★") && !line.startsWith("To upgrade") && !line.startsWith("Proceeding"));
  return firstLine ?? "";
}

function collectRemoteErrors(mobileRoot = MOBILE_ROOT) {
  const errors = [];
  const whoami = runEas(["whoami", "--non-interactive"], mobileRoot);
  if (whoami.status !== 0) {
    errors.push("eas whoami failed. Sign in as sikarwar2010 or set EXPO_TOKEN for that account.");
    return errors;
  }
  const account = parseWhoami(whoami.stdout);
  if (account !== EXPECTED_EAS_OWNER) {
    errors.push(`eas whoami must be "${EXPECTED_EAS_OWNER}" (got "${account || "unknown"}").`);
  }

  const info = runEas(["project:info"], mobileRoot);
  if (info.status !== 0) {
    errors.push(
      "eas project:info failed. Verify EXPO_TOKEN can access @sikarwar2010/mobile and its configured project ID, then retry.",
    );
    return errors;
  }

  const combined = `${info.stdout}\n${info.stderr}`;
  if (!combined.includes(EXPECTED_EAS_PROJECT_ID)) {
    errors.push(`eas project:info did not report project ID ${EXPECTED_EAS_PROJECT_ID}.`);
  }
  const ownerPattern = new RegExp(`@${EXPECTED_EAS_OWNER}/|\\b${EXPECTED_EAS_OWNER}\\b`);
  if (!ownerPattern.test(combined)) {
    errors.push(`eas project:info did not report owner "${EXPECTED_EAS_OWNER}".`);
  }
  return errors;
}

function main() {
  const remote = process.argv.includes("--remote");
  const errors = collectConfigErrors();
  if (remote) {
    errors.push(...collectRemoteErrors());
  }
  if (errors.length > 0) {
    for (const error of errors) fail(error);
    process.exit(1);
  }
  console.log(
    `EAS project verification passed for @${EXPECTED_EAS_OWNER}/${EXPECTED_SLUG} (${EXPECTED_EAS_PROJECT_ID}).`,
  );
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main();
}
