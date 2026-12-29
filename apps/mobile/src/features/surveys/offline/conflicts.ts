import { recordToFields } from "../lib/patch.ts"
import { DECIMAL_FIELDS, type SurveyEditableFields, type SurveyPatch } from "../types.ts"

type FieldKey = keyof SurveyEditableFields

/**
 * For each locally edited field: the server values we already know about (the value first edited, plus any
 * value we tried to send). Any other value on the server means someone else changed the field meanwhile.
 */
export type PatchBase = Partial<Record<FieldKey, unknown[]>>

const NOT_COMPARED = new Set<string>(["gpsSource", "plotAreaSqMeter", "plinthAreaSqMeter", "propertyId"])

const GPS_POINT: readonly string[] = ["latitude", "longitude"]
/** Describe a GPS reading. They only matter when the point itself differs. */
export const GPS_DETAILS: readonly string[] = ["gpsAccuracyMeters", "capturedAt"]

function comparable(key: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return ""
  if (key === "capturedAt") return String(new Date(String(value)).getTime())
  // Prisma decimals arrive as "100.00" while the form holds 100.
  if (DECIMAL_FIELDS.some((field) => field === key)) return String(Number(value))
  return typeof value === "string" ? value.trim() : String(value)
}

/** Remembers the original server value the first time a field is edited. */
export function rememberBase(base: PatchBase, fields: SurveyEditableFields, patch: SurveyPatch): PatchBase {
  const next: PatchBase = { ...base }
  for (const key of Object.keys(patch) as FieldKey[]) {
    if (NOT_COMPARED.has(key) || next[key]) continue
    next[key] = [fields[key] ?? null]
  }
  return next
}

/** Values we send may be stored even when the response is lost, so they are not a conflict later. */
export function rememberSent(base: PatchBase, sent: SurveyPatch): PatchBase {
  const next: PatchBase = { ...base }
  for (const key of Object.keys(sent) as FieldKey[]) {
    const known = next[key]
    if (known) next[key] = [...known, sent[key as keyof SurveyPatch] ?? null].slice(-6)
  }
  return next
}

export function forgetKeys(base: PatchBase, remaining: SurveyPatch): PatchBase {
  const next: PatchBase = {}
  for (const key of Object.keys(remaining) as FieldKey[]) {
    if (base[key]) next[key] = base[key]
  }
  return next
}

export function conflictingFields(
  server: SurveyEditableFields,
  patch: SurveyPatch,
  base: PatchBase
): (keyof SurveyPatch)[] {
  const current = recordToFields(server)
  const keys = Object.keys(patch) as (keyof SurveyPatch)[]
  const changed = keys.filter((key) => {
    const known = base[key as FieldKey]
    if (!known) return false
    const serverValue = comparable(key, current[key as FieldKey])
    if (serverValue === comparable(key, patch[key])) return false
    return !known.some((value) => comparable(key, value) === serverValue)
  })
  // A GPS reading is kept or replaced as a whole, so its time and accuracy always follow its point.
  const pointChanged = changed.some((key) => GPS_POINT.includes(key))
  return keys.filter((key) =>
    GPS_POINT.includes(key) || GPS_DETAILS.includes(key) ? pointChanged : changed.includes(key)
  )
}
