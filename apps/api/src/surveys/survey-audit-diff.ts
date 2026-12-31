const SENSITIVE_KEY = /password|token|secret|authorization|credential|cookie|jwt/i

export type FieldChange = {
  field: string
  from: unknown
  to: unknown
}

export function normalizeAuditValue(value: unknown): unknown {
  if (value === undefined) return null
  if (typeof value === "string") {
    const trimmed = value.trim()
    return trimmed.length === 0 ? null : trimmed
  }
  if (value instanceof Date) return value.toISOString()
  if (
    typeof value === "object" &&
    value !== null &&
    "toFixed" in value &&
    typeof (value as { toFixed?: unknown }).toFixed === "function"
  ) {
    return (value as { toString: () => string }).toString()
  }
  return value
}

function stringifyAuditValue(value: unknown): string {
  if (value === null || value === undefined) return "—"
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value)
  try {
    return JSON.stringify(value)
  } catch {
    return "—"
  }
}

export function valuesEqual(left: unknown, right: unknown): boolean {
  const a = normalizeAuditValue(left)
  const b = normalizeAuditValue(right)
  if (a === b) return true
  if (a === null || b === null) return false
  if (typeof a === "object" || typeof b === "object") {
    try {
      return JSON.stringify(a) === JSON.stringify(b)
    } catch {
      return false
    }
  }
  return stringifyAuditValue(a) === stringifyAuditValue(b)
}

export function sanitizeAuditRecord(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input)) {
    if (SENSITIVE_KEY.test(key)) continue
    if (key === "operationId" || key === "source") continue
    out[key] = sanitizeAuditValue(value)
  }
  return out
}

function sanitizeAuditValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(item => sanitizeAuditValue(item))
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return sanitizeAuditRecord(value as Record<string, unknown>)
  }
  if (typeof value === "string" && value.length > 500) return `${value.slice(0, 500)}…`
  return normalizeAuditValue(value)
}

export function diffSurveyFields(previous: Record<string, unknown>, patch: Record<string, unknown>): FieldChange[] {
  const changes: FieldChange[] = []
  for (const [field, next] of Object.entries(patch)) {
    if (field === "operationId" || field === "source") continue
    if (SENSITIVE_KEY.test(field)) continue
    if (next === undefined) continue
    const before = previous[field]
    if (valuesEqual(before, next)) continue
    changes.push({
      field,
      from: sanitizeAuditValue(before),
      to: sanitizeAuditValue(next),
    })
  }
  return changes
}

export function mergeFieldChanges(existing: FieldChange[], incoming: FieldChange[]): FieldChange[] {
  const byField = new Map<string, FieldChange>()
  for (const change of existing) {
    byField.set(change.field, change)
  }
  for (const change of incoming) {
    const prior = byField.get(change.field)
    if (prior) {
      if (valuesEqual(prior.from, change.to)) {
        byField.delete(change.field)
      } else {
        byField.set(change.field, { field: change.field, from: prior.from, to: change.to })
      }
    } else {
      byField.set(change.field, change)
    }
  }
  return [...byField.values()]
}

export function parseFieldChanges(value: unknown): FieldChange[] {
  if (!Array.isArray(value)) return []
  const changes: FieldChange[] = []
  for (const item of value) {
    if (!item || typeof item !== "object") continue
    const row = item as Record<string, unknown>
    if (typeof row.field !== "string" || !row.field) continue
    changes.push({ field: row.field, from: row.from ?? null, to: row.to ?? null })
  }
  return changes
}

export function formatChangeSummary(changes: FieldChange[]): string {
  if (changes.length === 0) return "No field changes"
  return changes
    .map(change => {
      const from = stringifyAuditValue(change.from)
      const to = stringifyAuditValue(change.to)
      return `${change.field}: ${from} → ${to}`
    })
    .join("; ")
}
