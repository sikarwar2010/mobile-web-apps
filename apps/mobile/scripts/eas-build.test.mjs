import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { describeExitCode, identityErrors, nodeVersionError } from "./check-config.mjs"
import { buildErrors } from "./verify-eas-build.mjs"
import { EXPECTED_ANDROID_PACKAGE, EXPECTED_EAS_PROJECT_ID } from "./verify-eas-project.mjs"

const finished = {
  status: "FINISHED",
  platform: "ANDROID",
  buildProfile: "preview",
  appIdentifier: EXPECTED_ANDROID_PACKAGE,
  app: { id: EXPECTED_EAS_PROJECT_ID },
  gitCommitHash: "abc",
  artifacts: { applicationArchiveUrl: "https://expo.dev/artifacts/eas/x.apk" },
}

describe("verify-eas-build", () => {
  const expected = { profile: "preview", commit: "abc" }

  it("accepts a finished APK of this commit", () => {
    assert.deepEqual(buildErrors(finished, expected), [])
  })

  it("rejects a build that is only queued", () => {
    const queued = { ...finished, status: "IN_QUEUE", artifacts: {} }
    assert.equal(buildErrors(queued, expected).length, 2)
  })

  for (const [name, change] of Object.entries({
    "failed build": { status: "ERRORED" },
    "other project": { app: { id: "other" } },
    "other commit": { gitCommitHash: "def" },
    "wrong file type": { artifacts: { applicationArchiveUrl: "https://expo.dev/artifacts/eas/x.aab" } },
  })) {
    it(`rejects: ${name}`, () => assert.equal(buildErrors({ ...finished, ...change }, expected).length, 1))
  }

  it("rejects an empty result", () => {
    assert.equal(buildErrors(undefined, expected).length, 1)
  })
})

describe("check-config", () => {
  it("explains the Windows fail-fast code in both spellings", () => {
    assert.match(describeExitCode(3221226505), /0xC0000409/)
    assert.match(describeExitCode(-1073740791), /0xC0000409/)
    assert.equal(describeExitCode(1), "1")
  })

  it("accepts only the pinned Node.js major version", () => {
    assert.equal(nodeVersionError("24.19.0"), null)
    assert.match(nodeVersionError("26.7.0"), /Node\.js 24\.x is required/)
  })

  it("names every wrong identity field", () => {
    assert.equal(identityErrors({}, "preview").length, 6)
  })
})
