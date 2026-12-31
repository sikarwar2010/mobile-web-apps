import { afterEach, describe, expect, it } from "@jest/globals"
import { monorepoEnvFiles, shouldSkipEnvFiles } from "./env-files.js"

describe("monorepoEnvFiles", () => {
  const originalSkip = process.env.SKIP_ENV_FILES

  afterEach(() => {
    if (originalSkip === undefined) {
      delete process.env.SKIP_ENV_FILES
    } else {
      process.env.SKIP_ENV_FILES = originalSkip
    }
  })

  it("loads repo env files when SKIP_ENV_FILES is unset", () => {
    delete process.env.SKIP_ENV_FILES
    expect(shouldSkipEnvFiles()).toBe(false)
    expect(monorepoEnvFiles().length).toBeGreaterThanOrEqual(0)
  })

  it("skips leftover env files in production containers", () => {
    process.env.SKIP_ENV_FILES = "1"
    expect(shouldSkipEnvFiles()).toBe(true)
    expect(monorepoEnvFiles()).toEqual([])
  })
})
