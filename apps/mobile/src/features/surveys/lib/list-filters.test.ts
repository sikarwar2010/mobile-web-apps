import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { isListFilterId, LIST_FILTERS } from "./list-filters.ts"

describe("survey list filters", () => {
  const statuses = (id: string) => LIST_FILTERS.find((filter) => filter.id === id)?.statuses

  it("lists the same statuses the dashboard tiles count", () => {
    assert.deepEqual(statuses("drafts"), [{ surveyStatus: "DRAFT" }, { surveyStatus: "IN_PROGRESS" }])
    assert.deepEqual(statuses("needsCorrection"), [{ surveyStatus: "REJECTED" }, { surveyStatus: "REOPENED" }])
    assert.deepEqual(statuses("underQc"), [{ surveyStatus: "SUBMITTED", qcStatus: "PENDING" }])
  })

  it("rejects unknown filters from a link", () => {
    assert.equal(isListFilterId("approved"), true)
    assert.equal(isListFilterId("deleted"), false)
    assert.equal(isListFilterId(undefined), false)
  })
})
