/**
 * Imported surveys must enter the existing QC workflow.
 * Historical workbooks may contain APPROVED statuses; those are remapped so
 * import cannot bypass QC review.
 */
export function sanitizeImportedWorkflow<TSurvey extends string, TQc extends string>(input: {
  surveyStatus?: TSurvey | null
  qcStatus?: TQc | null
}): { surveyStatus: TSurvey | "DRAFT" | "SUBMITTED"; qcStatus: TQc | "PENDING" } {
  const surveyStatus = (input.surveyStatus?.trim() || "DRAFT") as TSurvey | "DRAFT"
  const qcStatus = (input.qcStatus?.trim() || "PENDING") as TQc | "PENDING"
  if (surveyStatus === "APPROVED" || qcStatus === "APPROVED") {
    return { surveyStatus: "SUBMITTED", qcStatus: "PENDING" }
  }
  return { surveyStatus, qcStatus }
}
