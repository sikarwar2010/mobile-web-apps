#!/usr/bin/env node
/**
 * The only supported way to start an Android cloud build: node ./scripts/eas-build.mjs <profile> [eas build options]
 *
 * Checks the config with the variables stored in the matching EAS environment, and starts the build only if that
 * passes. Works from any folder.
 */
import path from "node:path"
import { fileURLToPath } from "node:url"
import { spawnProcessSync } from "./run-process.mjs"

const MOBILE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const PROFILES = ["development", "preview", "production"]

const [profile, ...rest] = process.argv.slice(2)
// pnpm passes a literal "--" on.
const extraArgs = rest.filter((arg) => arg !== "--")

if (!PROFILES.includes(profile)) {
  console.error(`Usage: node ./scripts/eas-build.mjs <${PROFILES.join("|")}> [eas build options]`)
  process.exit(1)
}

function run(command, args, stdio = "inherit") {
  const { status, error } = spawnProcessSync(command, args, {
    cwd: MOBILE_ROOT,
    stdio,
    env: { ...process.env, EXPO_NO_TELEMETRY: "1" },
  })
  if (error) console.error(`Could not start ${command}: ${error.message}`)
  if (status !== 0) process.exit(status || 1)
}

run("eas", ["env:exec", profile, `node ./scripts/check-config.mjs --profile ${profile}`, "--non-interactive"], [
  "inherit",
  // stderr, so that `--json` leaves only the build result on stdout.
  2,
  "inherit",
])
run("eas", ["build", "--platform", "android", "--profile", profile, ...extraArgs])
