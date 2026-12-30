import { describe, expect, it } from "@jest/globals"
import { sanitizeImportedWorkflow } from "./import-workflow.js"

describe("sanitizeImportedWorkflow", () => {
  it("keeps draft and submitted imports unchanged", () => {
    expect(sanitizeImportedWorkflow({ surveyStatus: "DRAFT", qcStatus: "PENDING" })).toEqual({
      surveyStatus: "DRAFT",
      qcStatus: "PENDING",
    })
    expect(sanitizeImportedWorkflow({ surveyStatus: "SUBMITTED", qcStatus: "PENDING" })).toEqual({
      surveyStatus: "SUBMITTED",
      qcStatus: "PENDING",
    })
  })

  it("remaps approved workbook statuses so QC is not bypassed", () => {
    expect(sanitizeImportedWorkflow({ surveyStatus: "APPROVED", qcStatus: "APPROVED" })).toEqual({
      surveyStatus: "SUBMITTED",
      qcStatus: "PENDING",
    })
    expect(sanitizeImportedWorkflow({ surveyStatus: "SUBMITTED", qcStatus: "APPROVED" })).toEqual({
      surveyStatus: "SUBMITTED",
      qcStatus: "PENDING",
    })
  })
})
