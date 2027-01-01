#!/usr/bin/env node
/**
 * Proves that an EAS build finished with the expected file:
 *   node ./scripts/verify-eas-build.mjs <result of `eas build --wait --json`> <profile>
 * In GitHub Actions the build must also come from the checked-out commit.
 */
import { appendFileSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { EXPECTED_ANDROID_PACKAGE, EXPECTED_EAS_PROJECT_ID } from "./verify-eas-project.mjs"

const EXTENSION = { preview: ".apk", production: ".aab" }

export function buildErrors(build, { profile, commit }) {
  if (!build) return ["EAS returned no build."]
  const errors = []
  const expect = (name, actual, wanted) => {
    if (actual !== wanted) errors.push(`${name} must be ${wanted} (got ${actual ?? "unset"}).`)
  }
  expect("status", build.status, "FINISHED")
  expect("platform", build.platform, "ANDROID")
  expect("profile", build.buildProfile, profile)
  expect("project", build.app?.id ?? build.project?.id, EXPECTED_EAS_PROJECT_ID)
  expect("package", build.appIdentifier, EXPECTED_ANDROID_PACKAGE)
  if (commit) expect("commit", build.gitCommitHash, commit)
  const url = build.artifacts?.applicationArchiveUrl
  if (!url || !new URL(url).pathname.endsWith(EXTENSION[profile])) {
    errors.push(`The build has no ${EXTENSION[profile]} file.`)
  }
  return errors
}

function main() {
  const [file, profile] = process.argv.slice(2)
  if (!file || !EXTENSION[profile]) {
    console.error("Usage: node ./scripts/verify-eas-build.mjs <build.json> <preview|production>")
    process.exit(1)
  }
  const builds = [JSON.parse(readFileSync(file, "utf8"))].flat()
  const errors = builds.length === 1 ? [] : [`Expected one build (got ${builds.length}).`]
  errors.push(...buildErrors(builds[0], { profile, commit: process.env.GITHUB_SHA }))
  if (errors.length > 0) {
    for (const error of errors) console.error(`EAS build verification failed: ${error}`)
    process.exit(1)
  }
  const [{ id, appVersion, appBuildVersion, artifacts }] = builds
  const summary = `EAS ${profile} build ${id} finished: version ${appVersion} (${appBuildVersion}), ${artifacts.applicationArchiveUrl}`
  console.log(summary)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
