import { describe, expect, it } from "@jest/globals"
import { diffSurveyFields, mergeFieldChanges, sanitizeAuditRecord } from "./survey-audit-diff.js"

describe("survey audit diffs", () => {
  it("skips no-op patches after normalized comparison", () => {
    expect(diffSurveyFields({ ownerName: "Asha" }, { ownerName: " Asha " })).toEqual([])
  })

  it("drops secrets and session metadata from diffs", () => {
    const changes = diffSurveyFields(
      { ownerName: "A", password: "old", operationId: "1" },
      { ownerName: "B", password: "new", token: "abc", operationId: "2", source: "MOBILE" }
    )
    expect(changes).toEqual([{ field: "ownerName", from: "A", to: "B" }])
    expect(sanitizeAuditRecord({ token: "x", ownerName: "B" })).toEqual({ ownerName: "B" })
  })

  it("merges retries by field and drops reverted values", () => {
    const merged = mergeFieldChanges(
      [{ field: "ownerName", from: "A", to: "B" }],
      [{ field: "ownerName", from: "B", to: "A" }]
    )
    expect(merged).toEqual([])
  })
})
