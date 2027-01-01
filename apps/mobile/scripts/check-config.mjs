#!/usr/bin/env node
/**
 * Evaluates app.config.ts through the real Expo CLI, as EAS does, and prints the actual error when it fails.
 * EAS CLI reports only an exit code.
 *
 *   node ./scripts/check-config.mjs                     structure and identity, no variables needed
 *   node ./scripts/check-config.mjs --profile preview   also requires valid variables in the environment
 *
 * Never prints credential values.
 */
import { spawn } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { resolvePackageBin } from "./run-process.mjs"
import { resolveMapsKeys } from "../src/lib/mobile-public-env.ts"
import { runMobileEnvPreflight } from "./validate-mobile-env.mjs"
import {
  collectConfigErrors,
  EXPECTED_ANDROID_PACKAGE,
  EXPECTED_EAS_OWNER,
  EXPECTED_EAS_PROJECT_ID,
  EXPECTED_SCHEME,
  EXPECTED_SLUG,
} from "./verify-eas-project.mjs"

const MOBILE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const PUBLIC_ENV = ["EXPO_PUBLIC_API_URL", "EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY"]
const MODES = [["--json"], ["--json", "--type", "public"], ["--json", "--type", "prebuild"]]

/** STATUS_STACK_BUFFER_OVERRUN: Windows reports every abort() this way, including a failed libuv assertion. */
const WINDOWS_FAIL_FAST = 0xc0000409

export function describeExitCode(code) {
  if (code !== null && code >>> 0 === WINDOWS_FAIL_FAST) {
    return `${code} (0xC0000409, Node.js aborted while exiting; the error above it is the cause)`
  }
  return String(code)
}

export function nodeVersionError(version = process.versions.node) {
  const wanted = readFileSync(path.join(MOBILE_ROOT, "../../.node-version"), "utf8").trim()
  const major = wanted.split(".")[0]
  return version.split(".")[0] === major
    ? null
    : `Node.js ${major}.x is required (.node-version: ${wanted}), but this is ${version} from ${process.execPath}.`
}

export function identityErrors(config, appEnv) {
  const expected = {
    owner: [config.owner, EXPECTED_EAS_OWNER],
    slug: [config.slug, EXPECTED_SLUG],
    scheme: [config.scheme, EXPECTED_SCHEME],
    "android.package": [config.android?.package, EXPECTED_ANDROID_PACKAGE],
    "extra.eas.projectId": [config.extra?.eas?.projectId, EXPECTED_EAS_PROJECT_ID],
    "extra.appEnv": [config.extra?.appEnv, appEnv],
  }
  return Object.entries(expected)
    .filter(([, [actual, wanted]]) => actual !== wanted)
    .map(([name, [actual, wanted]]) => `${name} must be "${wanted}" (got "${actual ?? "unset"}").`)
}

function evaluate(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [resolvePackageBin("expo", "expo", MOBILE_ROOT), "config", ...args], {
      cwd: MOBILE_ROOT,
      // Without telemetry Node exits cleanly after an error, so the exit code stays meaningful on Windows.
      env: { ...env, EXPO_NO_TELEMETRY: "1", EXPO_NO_DOTENV: "1", EXPO_CONFIG_PLUGIN_VERBOSE_ERRORS: "1" },
      windowsHide: true,
    })
    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (chunk) => (stdout += chunk))
    child.stderr.on("data", (chunk) => (stderr += chunk))
    child.on("error", reject)
    child.on("close", (code) => resolve({ code, stdout, stderr }))
  })
}

async function checkMode(appEnv, args, env) {
  const label = `APP_ENV=${appEnv} expo config ${args.join(" ")}`
  const { code, stdout, stderr } = await evaluate(args, { ...env, APP_ENV: appEnv })
  if (code !== 0) return [`${label} failed.\n${stderr.trim()}\nExit code: ${describeExitCode(code)}`]
  let config
  try {
    config = JSON.parse(stdout)
  } catch {
    return [`${label} did not print JSON.`]
  }
  const errors = identityErrors(config, appEnv).map((error) => `${label}: ${error}`)
  if (errors.length === 0) console.log(`ok  ${label}`)
  return errors
}

async function main() {
  const errors = collectConfigErrors()
  const nodeError = nodeVersionError()
  if (nodeError) errors.push(nodeError)

  const flag = process.argv.indexOf("--profile")
  if (flag >= 0) {
    const preflight = runMobileEnvPreflight()
    if (!preflight.ok) {
      errors.push(`${preflight.code}: ${preflight.message}`)
    } else {
      if (preflight.profile !== "development" && !resolveMapsKeys(process.env).android) {
        console.warn("warn EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY is not set. This build will hide the map preview.")
      }
      // EAS_BUILD selects the strict rules of the build server.
      const env = { ...process.env, EAS_BUILD: "true" }
      errors.push(...(await Promise.all(MODES.map((args) => checkMode(preflight.profile, args, env)))).flat())
    }
  } else {
    const env = { ...process.env }
    for (const name of [...PUBLIC_ENV, "EAS_BUILD"]) delete env[name]
    for (const appEnv of ["development", "preview", "production"]) {
      errors.push(...(await Promise.all(MODES.map((args) => checkMode(appEnv, args, env)))).flat())
    }
  }

  if (errors.length > 0) {
    for (const error of errors) console.error(`Mobile config check failed: ${error}`)
    process.exitCode = 1
    return
  }
  console.log("Mobile config check passed.")
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}
