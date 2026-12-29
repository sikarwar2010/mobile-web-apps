import type { QcStatus, SurveyStatus } from "../types.ts"

export type ListFilterId = "all" | "today" | "drafts" | "underQc" | "needsCorrection" | "approved"

type StatusFilter = { surveyStatus?: SurveyStatus; qcStatus?: QcStatus }

/** Each filter lists exactly the surveys its dashboard tile counts. */
export const LIST_FILTERS: readonly { id: ListFilterId; label: string; statuses: readonly StatusFilter[] }[] = [
  { id: "all", label: "All", statuses: [{}] },
  { id: "today", label: "Created today", statuses: [{}] },
  { id: "drafts", label: "Drafts", statuses: [{ surveyStatus: "DRAFT" }, { surveyStatus: "IN_PROGRESS" }] },
  { id: "underQc", label: "Under QC", statuses: [{ surveyStatus: "SUBMITTED", qcStatus: "PENDING" }] },
  {
    id: "needsCorrection",
    label: "Needs correction",
    statuses: [{ surveyStatus: "REJECTED" }, { surveyStatus: "REOPENED" }],
  },
  { id: "approved", label: "Approved", statuses: [{ surveyStatus: "APPROVED" }] },
]

export function isListFilterId(value: unknown): value is ListFilterId {
  return LIST_FILTERS.some((filter) => filter.id === value)
}
