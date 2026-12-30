import {
  collectSurveySubmitIssues,
  type SurveySubmitIssue,
  type SurveySubmitOwnerInput,
  type SurveySubmitStep,
} from "@workspace/validation"
import type { PhotoType, SurveyEditableFields } from "../types.ts"
import { parcelNumberError, unitNumberError } from "./field-format.ts"

export const STEP_IDS = [
  "start",
  "property",
  "owner",
  "rental",
  "address",
  "taxation",
  "area",
  "services",
  "gps",
  "photos",
  "review",
] as const
export type StepId = (typeof STEP_IDS)[number]

export const STEP_TITLES: Record<StepId, string> = {
  start: "Start",
  property: "Property",
  owner: "Owner",
  rental: "Rental",
  address: "Address",
  taxation: "Taxation",
  area: "Area",
  services: "Services",
  gps: "GPS",
  photos: "Photos",
  review: "Review",
}

/** Large title in the navy header. Chip labels stay short. */
export const HEADER_TITLES: Record<StepId, string> = {
  start: "Survey start",
  property: "Survey",
  owner: "Owner details",
  rental: "Rental & Occupancy Details",
  address: "Address",
  taxation: "Taxation",
  area: "Area",
  services: "Municipal services",
  gps: "GPS location",
  photos: "Photos",
  review: "Review & submit",
}

/** Single mark drawn inside each circular step chip. */
export const STEP_MARKS: Record<StepId, string> = {
  start: "0",
  property: "P",
  owner: "O",
  rental: "Rn",
  address: "A",
  taxation: "T",
  area: "5",
  services: "S",
  gps: "G",
  photos: "Ph",
  review: "R",
}

/** Merged local + server view the wizard evaluates. */
export type SurveySnapshot = SurveyEditableFields & {
  wardLabel: string | null
  floorCount: number
  coOwnerCount: number
  owners: SurveySubmitOwnerInput[]
  uploadedPhotoTypes: PhotoType[]
}

export type Requirement = { step: StepId; message: string; field?: string; code?: string }

function filled(value: unknown): boolean {
  if (value === null || value === undefined) return false
  if (typeof value === "string") return value.trim().length > 0
  return true
}

function toSubmitIssue(issue: SurveySubmitIssue): Requirement {
  return {
    step: issue.step as StepId,
    message: issue.message,
    field: issue.field,
    code: issue.code,
  }
}

/**
 * Shared API + mobile submit rules from `@workspace/validation`.
 */
export function submitRequirements(s: SurveySnapshot): Requirement[] {
  return collectSurveySubmitIssues({
    propertyId: s.propertyId,
    constructedYear: s.constructedYear,
    respondentName: s.respondentName,
    relationshipWithOwner: s.relationshipWithOwner,
    mobileNumber: s.mobileNumber,
    houseDoorNo: s.houseDoorNo,
    locality: s.locality,
    colony: s.colony,
    ownershipType: s.ownershipType,
    propertyUse: s.propertyUse,
    propertyType: s.propertyType,
    situation: s.situation,
    roadType: s.roadType,
    taxRateZone: s.taxRateZone,
    assessmentYear: s.assessmentYear,
    waterConnection: s.waterConnection,
    sourceOfWater: s.sourceOfWater,
    sanitationType: s.sanitationType,
    solidWasteCollection: s.solidWasteCollection,
    latitude: s.latitude == null ? null : Number(s.latitude),
    longitude: s.longitude == null ? null : Number(s.longitude),
    floorCount: s.floorCount,
    hasFrontPhoto: s.uploadedPhotoTypes.includes("FRONT"),
    owners:
      s.owners.length > 0 ? s.owners : s.coOwnerCount > 0 ? Array.from({ length: s.coOwnerCount }, () => ({})) : [],
  }).map(toSubmitIssue)
}

/**
 * Field-survey gates on top of the shared submit rules.
 * Parcel (5 digits), unit (3 digits), ward, side photo, and plot area are required in the mobile wizard.
 */
export function mobileFieldRequirements(s: SurveySnapshot): Requirement[] {
  const out = submitRequirements(s)
  if (!filled(s.wardId))
    out.push({ step: "property", message: "Select a ward", field: "wardId", code: "WARD_REQUIRED" })
  const parcelError = parcelNumberError(s.parcelNumber)
  if (parcelError) out.push({ step: "property", message: parcelError, field: "parcelNumber", code: "PARCEL_INVALID" })
  const unitError = unitNumberError(s.unitSubNo)
  if (unitError) out.push({ step: "property", message: unitError, field: "unitSubNo", code: "UNIT_INVALID" })
  if (!s.uploadedPhotoTypes.includes("SIDE")) {
    out.push({ step: "photos", message: "Side photo is required.", field: "photos", code: "SIDE_PHOTO_REQUIRED" })
  }
  if (!filled(s.plotAreaSqFt))
    out.push({ step: "area", message: "Plot area (sq ft)", field: "plotAreaSqFt", code: "PLOT_AREA_REQUIRED" })
  return out
}

/** Requirements that block leaving a specific step via Next. */
export function stepRequirements(s: SurveySnapshot, step: StepId): Requirement[] {
  return mobileFieldRequirements(s).filter((item) => item.step === step)
}

/** Map field keys to the first error message for inline display. */
export function fieldErrorMap(requirements: Requirement[]): Record<string, string> {
  const map: Record<string, string> = {}
  for (const item of requirements) {
    if (!item.field) continue
    const key = item.field.includes(".") ? item.field.split(".").pop()! : item.field
    if (item.field.startsWith("owners[")) {
      if (!(item.field in map)) map[item.field] = item.message
      continue
    }
    if (!(key in map)) map[key] = item.message
  }
  return map
}

const STEP_FIELDS: Record<Exclude<StepId, "gps" | "photos" | "review">, (keyof SurveySnapshot)[]> = {
  start: ["wardLabel", "propertyId"],
  property: ["parcelNumber", "unitSubNo", "sectorNo", "constructedYear"],
  owner: ["respondentName", "relationshipWithOwner", "mobileNumber"],
  rental: ["occupancyStatus"],
  address: ["houseDoorNo", "locality", "colony", "pinCode"],
  taxation: ["ownershipType", "propertyUse", "propertyType", "situation", "roadType", "taxRateZone", "assessmentYear"],
  area: ["plotAreaSqFt", "plinthAreaSqFt", "floorCount"],
  services: ["waterConnection", "sourceOfWater", "sanitationType", "solidWasteCollection"],
}

export type StepProgress = { filled: number; total: number; missing: string[] }

/** Informational completeness per section; `missing` (from submit rules) blocks Next/submit. */
export function stepProgress(s: SurveySnapshot): Record<StepId, StepProgress> {
  const requirements = mobileFieldRequirements(s)
  const missingFor = (step: StepId) => requirements.filter((r) => r.step === step).map((r) => r.message)

  const result = {} as Record<StepId, StepProgress>
  for (const step of STEP_IDS) {
    if (step === "gps") {
      const captured = filled(s.latitude) && filled(s.longitude)
      result.gps = { filled: captured ? 1 : 0, total: 1, missing: missingFor("gps") }
      continue
    }
    if (step === "photos") {
      const distinct = new Set(s.uploadedPhotoTypes)
      const required: PhotoType[] = ["FRONT", "SIDE"]
      result.photos = {
        filled: required.filter((type) => distinct.has(type)).length,
        total: required.length,
        missing: missingFor("photos"),
      }
      continue
    }
    if (step === "review") {
      const blockers = mobileFieldRequirements(s)
      result.review = {
        filled: blockers.length === 0 ? 1 : 0,
        total: 1,
        missing: blockers.map((item) => item.message),
      }
      continue
    }
    if (step === "owner") {
      const ownerFilled =
        (filled(s.respondentName) ? 1 : 0) +
        (filled(s.relationshipWithOwner) ? 1 : 0) +
        (s.owners.length > 0 &&
        s.owners.every((o) => filled(o.name) && filled(o.fatherOrHusbandName) && filled(o.mobile))
          ? 1
          : 0)
      result.owner = { filled: ownerFilled, total: 3, missing: missingFor("owner") }
      continue
    }
    const fields = STEP_FIELDS[step]
    const count = fields.filter((key) => {
      const value = s[key]
      return key === "floorCount" ? typeof value === "number" && value > 0 : filled(value)
    }).length
    result[step] = { filled: count, total: fields.length, missing: missingFor(step) }
  }
  return result
}

const SERVER_MESSAGE_STEPS: [RegExp, StepId][] = [
  [/floor/i, "area"],
  [/photo/i, "photos"],
  [/gps|latitude|longitude/i, "gps"],
  [/tenant|rental|occupancy|rent/i, "rental"],
  [/co-owner|joint|owner|respondent|relationship|father|mobile/i, "owner"],
  [/house|locality|colony|address/i, "address"],
  [/situation|road|tax|ownership|property use|property type|assessment/i, "taxation"],
  [/water|sanitation|solid waste|source of water/i, "services"],
  [/constructed|parcel|unit|ward/i, "property"],
  [/property/i, "property"],
]

/** Routes an API submit error to the step that fixes it. */
export function stepForServerMessage(message: string): StepId | null {
  for (const [pattern, step] of SERVER_MESSAGE_STEPS) {
    if (pattern.test(message)) return step
  }
  return null
}

export function stepForSubmitIssue(issue: { step?: string; message: string }): StepId | null {
  if (issue.step && isStepId(issue.step)) return issue.step
  return stepForServerMessage(issue.message)
}

export function isStepId(value: string): value is StepId {
  return STEP_IDS.some((step) => step === value)
}

/** QC remark `section` values are step ids; anything else falls back to message matching. */
export function stepForRemarkSection(section: string | null, body: string): StepId | null {
  if (section && isStepId(section)) return section
  return stepForServerMessage(body)
}

export function groupRequirementsByStep(requirements: Requirement[]): Partial<Record<StepId, Requirement[]>> {
  const grouped: Partial<Record<StepId, Requirement[]>> = {}
  for (const item of requirements) {
    const list = grouped[item.step] ?? []
    list.push(item)
    grouped[item.step] = list
  }
  return grouped
}

export type { SurveySubmitIssue, SurveySubmitStep }
