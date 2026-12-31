import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { computeWebDeploymentId } from "./compute-web-deployment-id.mjs"

describe("compute-web-deployment-id", () => {
  it("returns a Next.js-safe id derived from web build inputs", () => {
    const id = computeWebDeploymentId()
    assert.match(id, /^[a-zA-Z0-9_-]+$/)
    assert.equal(id.length, 20)
  })

  it("honors a sanitized NEXT_DEPLOYMENT_ID override", () => {
    const previous = process.env.NEXT_DEPLOYMENT_ID
    process.env.NEXT_DEPLOYMENT_ID = "release_2026.12.31"
    try {
      assert.equal(computeWebDeploymentId(), "release_20261231")
    } finally {
      if (previous === undefined) delete process.env.NEXT_DEPLOYMENT_ID
      else process.env.NEXT_DEPLOYMENT_ID = previous
    }
  })
})
