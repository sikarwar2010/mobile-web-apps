import type { Workbook } from "exceljs"

/** One `GROUP BY ulbId, surveyStatus, qcStatus` bucket. */
export type UlbStatusCount = { ulbId: string; surveyStatus: string; qcStatus: string; count: number }

export type UlbSummaryRow = {
  code: string
  name: string
  total: number
  /** Not yet submitted for QC (draft, in progress or reopened). */
  draft: number
  pendingQc: number
  approved: number
  rejected: number
  /** Approved share of all surveys, 0–1. Same rule as the dashboard's municipality performance. */
  approvalRate: number
}

export const ULB_SUMMARY_SHEET_NAME = "Municipality Summary"

export function buildUlbSummary(
  counts: readonly UlbStatusCount[],
  ulbs: ReadonlyArray<{ id: string; code: string; name: string }>
): UlbSummaryRow[] {
  const ulbById = new Map(ulbs.map((ulb) => [ulb.id, ulb]))
  const byUlb = new Map<string, UlbSummaryRow>()

  for (const { ulbId, surveyStatus, qcStatus, count } of counts) {
    const ulb = ulbById.get(ulbId)
    const row = byUlb.get(ulbId) ?? {
      code: ulb?.code ?? ulbId,
      name: ulb?.name ?? "Unknown ULB",
      total: 0,
      draft: 0,
      pendingQc: 0,
      approved: 0,
      rejected: 0,
      approvalRate: 0,
    }
    row.total += count
    if (qcStatus === "APPROVED") row.approved += count
    else if (qcStatus === "REJECTED") row.rejected += count
    else if (surveyStatus === "SUBMITTED") row.pendingQc += count
    else row.draft += count
    byUlb.set(ulbId, row)
  }

  return [...byUlb.values()]
    .map((row) => ({ ...row, approvalRate: row.total > 0 ? row.approved / row.total : 0 }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** Adds the per-municipality totals sheet, with a grand total when more than one ULB is in scope. */
export function addUlbSummarySheet(workbook: Workbook, rows: readonly UlbSummaryRow[]): void {
  const sheet = workbook.addWorksheet(ULB_SUMMARY_SHEET_NAME)
  sheet.columns = [
    { header: "ULB Code", key: "code", width: 14 },
    { header: "Municipality", key: "name", width: 36 },
    { header: "Total Surveys", key: "total", width: 15 },
    { header: "Not Submitted", key: "draft", width: 15 },
    { header: "Pending QC", key: "pendingQc", width: 13 },
    { header: "Approved", key: "approved", width: 12 },
    { header: "Rejected", key: "rejected", width: 12 },
    { header: "Approval Rate", key: "approvalRate", width: 15, style: { numFmt: "0.0%" } },
  ]
  sheet.addRows([...rows])
  sheet.getRow(1).font = { bold: true }

  if (rows.length > 1) {
    const sum = (key: "total" | "draft" | "pendingQc" | "approved" | "rejected") =>
      rows.reduce((acc, row) => acc + row[key], 0)
    const total = sum("total")
    const approved = sum("approved")
    sheet.addRow({
      name: "Total",
      total,
      draft: sum("draft"),
      pendingQc: sum("pendingQc"),
      approved,
      rejected: sum("rejected"),
      approvalRate: total > 0 ? approved / total : 0,
    }).font = { bold: true }
  }
}
