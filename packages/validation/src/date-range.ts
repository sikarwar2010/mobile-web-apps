const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

/**
 * Inclusive createdAt range for report filters. A date without a time means the whole UTC day,
 * so "to 31 Jan" includes surveys captured during 31 January.
 */
export function reportDateRange(dateFrom?: string, dateTo?: string): { gte?: Date; lte?: Date } | undefined {
  if (!dateFrom && !dateTo) return undefined
  const range: { gte?: Date; lte?: Date } = {}
  if (dateFrom) range.gte = new Date(dateFrom)
  if (dateTo) range.lte = new Date(DATE_ONLY.test(dateTo) ? `${dateTo}T23:59:59.999Z` : dateTo)
  return range
}
