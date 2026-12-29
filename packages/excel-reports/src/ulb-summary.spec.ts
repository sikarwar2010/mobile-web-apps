import { describe, expect, it } from "@jest/globals"
import ExcelJS from "exceljs"
import { ULB_SUMMARY_SHEET_NAME, addUlbSummarySheet, buildUlbSummary } from "./ulb-summary.js"

const ulbs = [
  { id: "u1", code: "801262", name: "Etah" },
  { id: "u2", code: "801263", name: "Bhargain" },
]

describe("municipality summary", () => {
  const rows = buildUlbSummary(
    [
      { ulbId: "u1", surveyStatus: "DRAFT", qcStatus: "PENDING", count: 3 },
      { ulbId: "u1", surveyStatus: "REOPENED", qcStatus: "PENDING", count: 1 },
      { ulbId: "u1", surveyStatus: "SUBMITTED", qcStatus: "PENDING", count: 4 },
      { ulbId: "u1", surveyStatus: "APPROVED", qcStatus: "APPROVED", count: 10 },
      { ulbId: "u1", surveyStatus: "REJECTED", qcStatus: "REJECTED", count: 2 },
      { ulbId: "u2", surveyStatus: "DRAFT", qcStatus: "PENDING", count: 5 },
    ],
    ulbs
  )

  it("counts every survey once and derives the approval rate", () => {
    expect(rows).toEqual([
      { code: "801263", name: "Bhargain", total: 5, draft: 5, pendingQc: 0, approved: 0, rejected: 0, approvalRate: 0 },
      { code: "801262", name: "Etah", total: 20, draft: 4, pendingQc: 4, approved: 10, rejected: 2, approvalRate: 0.5 },
    ])
  })

  it("writes a readable sheet with a grand total", () => {
    const workbook = new ExcelJS.Workbook()
    addUlbSummarySheet(workbook, rows)
    const sheet = workbook.getWorksheet(ULB_SUMMARY_SHEET_NAME)
    expect(sheet?.rowCount).toBe(4)
    expect(sheet?.getCell("B3").value).toBe("Etah")
    expect(sheet?.getCell("B4").value).toBe("Total")
    expect(sheet?.getCell("C4").value).toBe(25)
    expect(sheet?.getCell("H4").value).toBeCloseTo(0.4)
    expect(sheet?.getCell("H4").numFmt).toBe("0.0%")
  })

  it("returns no rows for an empty scope", () => {
    expect(buildUlbSummary([], ulbs)).toEqual([])
  })
})
