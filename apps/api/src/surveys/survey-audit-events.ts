/** Business audit event types shown in Survey Registry and QC Registry. */
export const BUSINESS_AUDIT_EVENTS = [
  "SURVEY_CREATED",
  "SURVEY_UPDATED",
  "SURVEY_SUBMITTED",
  "QC_REVIEWED",
  "SURVEY_REJECTED",
  "SURVEY_RESUBMITTED",
  "SURVEY_APPROVED",
  "SURVEY_REOPENED",
  "SURVEY_IMPORTED",
  "SURVEY_DELETED",
] as const

export type BusinessAuditEvent = (typeof BUSINESS_AUDIT_EVENTS)[number]

export const AUDIT_SOURCES = ["MOBILE", "WEB", "IMPORT", "SYSTEM"] as const
export type AuditSource = (typeof AUDIT_SOURCES)[number]

const ACTION_TO_EVENT: Record<string, BusinessAuditEvent> = {
  CREATED: "SURVEY_CREATED",
  "survey.created": "SURVEY_CREATED",
  SURVEY_CREATED: "SURVEY_CREATED",
  UPDATED: "SURVEY_UPDATED",
  SURVEY_UPDATED: "SURVEY_UPDATED",
  SUBMITTED: "SURVEY_SUBMITTED",
  "survey.submitted": "SURVEY_SUBMITTED",
  SURVEY_SUBMITTED: "SURVEY_SUBMITTED",
  SURVEY_RESUBMITTED: "SURVEY_RESUBMITTED",
  REJECTED: "SURVEY_REJECTED",
  "qc.reject": "SURVEY_REJECTED",
  SURVEY_REJECTED: "SURVEY_REJECTED",
  APPROVED: "SURVEY_APPROVED",
  "qc.approve": "SURVEY_APPROVED",
  SURVEY_APPROVED: "SURVEY_APPROVED",
  REOPENED: "SURVEY_REOPENED",
  "qc.reopened": "SURVEY_REOPENED",
  SURVEY_REOPENED: "SURVEY_REOPENED",
  IMPORTED: "SURVEY_IMPORTED",
  SURVEY_IMPORTED: "SURVEY_IMPORTED",
  DELETED: "SURVEY_DELETED",
  "survey.deleted": "SURVEY_DELETED",
  SURVEY_DELETED: "SURVEY_DELETED",
  "survey.qc_corrected": "QC_REVIEWED",
  QC_REVIEWED: "QC_REVIEWED",
}

/** Actions that stay in the business timeline besides mapped events. */
const BUSINESS_TIMELINE_ACTIONS = new Set([
  ...Object.keys(ACTION_TO_EVENT),
  "STATUS_IN_PROGRESS",
  "SURVEY_ASSIGNED",
  "RESTORED",
  "survey.draft_reassigned",
  "qc.quarantined",
  "survey.qc_identity_swapped",
])

const HIDDEN_TECHNICAL_ACTIONS = new Set(["IMPORT_UPDATED", "RENTAL_CREATED", "RENTAL_UPDATED", "RENTAL_DELETED"])

export function eventTypeForAction(action: string, previousStatus?: string | null): BusinessAuditEvent | null {
  if (action === "SUBMITTED" && previousStatus === "REOPENED") return "SURVEY_RESUBMITTED"
  return ACTION_TO_EVENT[action] ?? ACTION_TO_EVENT[action.trim()] ?? null
}

export function isHiddenTechnicalAuditAction(action: string): boolean {
  return HIDDEN_TECHNICAL_ACTIONS.has(action)
}

export function isBusinessTimelineAction(action: string): boolean {
  if (isHiddenTechnicalAuditAction(action)) return false
  if (BUSINESS_TIMELINE_ACTIONS.has(action)) return true
  return eventTypeForAction(action) !== null
}

export function isAuditSource(value: unknown): value is AuditSource {
  return typeof value === "string" && (AUDIT_SOURCES as readonly string[]).includes(value)
}

export function defaultSourceForAction(action: string): AuditSource {
  if (action === "IMPORTED" || action === "IMPORT_UPDATED" || action === "SURVEY_IMPORTED") return "IMPORT"
  return "SYSTEM"
}
