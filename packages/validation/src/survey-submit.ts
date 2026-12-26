/**
 * Shared final-submit rules for property surveys.
 * Used by the mobile wizard checklist and `SurveysService.submit()`.
 * Draft patches stay optional; these rules apply only at submission.
 */

import {
  AssessmentYearSchema,
  OwnershipTypeSchema,
  PropertyTypeSchema,
  PropertyUseSchema,
  RoadTypeSchema,
  SituationSchema,
  TaxRateZoneSchema,
} from "./survey.schema.js"

export const MIN_CONSTRUCTED_YEAR = 1800

export const OWNER_NAME_UNAVAILABLE = "N/A"

export type SurveySubmitStep =
  | "property"
  | "owner"
  | "address"
  | "taxation"
  | "area"
  | "services"
  | "gps"
  | "photos"

export type SurveySubmitIssue = {
  code: string
  field: string
  step: SurveySubmitStep
  message: string
}

export type SurveySubmitOwnerInput = {
  name?: string | null
  fatherOrHusbandName?: string | null
  mobile?: string | null
  alternateMobile?: string | null
}

export type SurveySubmitInput = {
  propertyId?: string | null
  constructedYear?: number | null
  respondentName?: string | null
  relationshipWithOwner?: string | null
  mobileNumber?: string | null
  houseDoorNo?: string | null
  locality?: string | null
  colony?: string | null
  ownershipType?: string | null
  propertyUse?: string | null
  propertyType?: string | null
  situation?: string | null
  roadType?: string | null
  taxRateZone?: string | null
  assessmentYear?: string | null
  waterConnection?: string | null
  sourceOfWater?: string | null
  sanitationType?: string | null
  solidWasteCollection?: boolean | null
  latitude?: number | null
  longitude?: number | null
  floorCount?: number
  hasFrontPhoto?: boolean
  owners?: SurveySubmitOwnerInput[]
}

const WATER_CONNECTIONS = new Set(["YES", "NO", "PARTIAL"])
const SOURCES_OF_WATER = new Set(["GOVERNMENT_TAP", "DUG_WELL", "BOREWELL", "OTHER"])
const SANITATION_TYPES = new Set(["SEWER_SYSTEM", "SEPTIC_TANK", "SURFACE_DRAIN", "NO_TOILET", "OTHER"])

function issue(
  code: string,
  field: string,
  step: SurveySubmitStep,
  message: string,
): SurveySubmitIssue {
  return { code, field, step, message }
}

/** True when the value is present for a required field. Boolean `false` is valid. */
export function isFilled(value: unknown): boolean {
  if (value === null || value === undefined) return false
  if (typeof value === "string") return value.trim().length > 0
  return true
}

export function trimString(value: string | null | undefined): string {
  return typeof value === "string" ? value.trim() : ""
}

/** Intentional owner-name fallback; blank names are never treated as this. */
export function isOwnerNameUnavailable(value: string | null | undefined): boolean {
  return trimString(value).toUpperCase() === OWNER_NAME_UNAVAILABLE
}

export function isValidOwnerName(value: string | null | undefined): boolean {
  const trimmed = trimString(value)
  if (trimmed.length === 0) return false
  return true
}

/** Indian mobile: exactly 10 digits starting with 6–9. */
export function indianMobileError(value: string | null | undefined): string | undefined {
  const trimmed = trimString(value)
  if (trimmed.length === 0) return "Enter a valid 10-digit mobile number."
  const digits = trimmed.replace(/\D/g, "")
  if (!/^[6-9]\d{9}$/.test(digits) || digits.length !== 10) {
    return "Enter a valid 10-digit mobile number."
  }
  return undefined
}

export function currentCalendarYear(now: Date = new Date()): number {
  return now.getFullYear()
}

/**
 * Validates constructed year for submit and inline UX.
 * Empty → required; non-integer / below 1800 → invalid; future → future error.
 */
export function constructedYearSubmitError(
  value: number | null | undefined,
  now: Date = new Date(),
): string | undefined {
  if (value === null || value === undefined) return "Constructed year is required."
  const maxYear = currentCalendarYear(now)
  if (!Number.isInteger(value) || value < MIN_CONSTRUCTED_YEAR) {
    return "Enter a valid constructed year."
  }
  if (value > maxYear) return "Constructed year cannot be in the future."
  return undefined
}

export function parseConstructedYearInput(
  value: string,
  now: Date = new Date(),
): { year: number | null; error?: string; pending?: boolean } {
  const trimmed = value.trim()
  if (trimmed === "") return { year: null }
  if (!/^\d+$/.test(trimmed)) return { year: null, error: "Enter a valid constructed year." }
  if (trimmed.length < 4) return { year: null, pending: true }
  if (trimmed.length > 4) return { year: null, error: "Enter a valid constructed year." }
  const year = Number(trimmed)
  const error = constructedYearSubmitError(year, now)
  if (error) return { year: null, error }
  return { year }
}

function pushOwnerIssues(owners: SurveySubmitOwnerInput[] | undefined, out: SurveySubmitIssue[]): void {
  const list = owners ?? []
  if (list.length === 0) {
    out.push(issue("OWNER_REQUIRED", "owners", "owner", "At least one owner is required."))
    return
  }
  list.forEach((owner, index) => {
    const prefix = `owners[${index}]`
    if (!isValidOwnerName(owner.name)) {
      out.push(issue("OWNER_NAME_REQUIRED", `${prefix}.name`, "owner", "Owner name is required."))
    }
    if (!isFilled(owner.fatherOrHusbandName)) {
      out.push(
        issue(
          "FATHER_HUSBAND_NAME_REQUIRED",
          `${prefix}.fatherOrHusbandName`,
          "owner",
          "Father/Husband name is required.",
        ),
      )
    }
    const mobileError = indianMobileError(owner.mobile)
    if (mobileError) {
      out.push(issue("MOBILE_INVALID", `${prefix}.mobile`, "owner", mobileError))
    }
    const alternate = trimString(owner.alternateMobile)
    if (alternate.length > 0) {
      const alternateError = indianMobileError(alternate)
      if (alternateError) {
        out.push(issue("ALTERNATE_MOBILE_INVALID", `${prefix}.alternateMobile`, "owner", alternateError))
      }
    }
  })
}

function isEnumValue(schema: { safeParse: (v: unknown) => { success: boolean } }, value: unknown): boolean {
  return schema.safeParse(value).success
}

/**
 * Full survey submit validation shared by mobile and API.
 * Does not include mobile-only gates (parcel length, side photo, plot area, ward).
 */
export function collectSurveySubmitIssues(
  input: SurveySubmitInput,
  now: Date = new Date(),
): SurveySubmitIssue[] {
  const out: SurveySubmitIssue[] = []
  const yearError = constructedYearSubmitError(input.constructedYear, now)
  if (yearError) {
    out.push(issue("CONSTRUCTED_YEAR_INVALID", "constructedYear", "property", yearError))
  }
  if (!isFilled(input.respondentName)) {
    out.push(issue("RESPONDENT_NAME_REQUIRED", "respondentName", "owner", "Name of respondent is required."))
  }
  if (!isFilled(input.relationshipWithOwner)) {
    out.push(
      issue(
        "RELATIONSHIP_REQUIRED",
        "relationshipWithOwner",
        "owner",
        "Relationship with owner is required.",
      ),
    )
  }
  pushOwnerIssues(input.owners, out)
  if (!isFilled(input.houseDoorNo)) {
    out.push(issue("HOUSE_NUMBER_REQUIRED", "houseDoorNo", "address", "House number is required."))
  }
  if (!isFilled(input.locality)) {
    out.push(issue("LOCALITY_REQUIRED", "locality", "address", "Locality is required."))
  }
  if (!isFilled(input.colony)) {
    out.push(issue("COLONY_REQUIRED", "colony", "address", "Colony is required."))
  }
  if (!isFilled(input.propertyId)) {
    out.push(issue("PROPERTY_ID_REQUIRED", "propertyId", "taxation", "Property ID required"))
  }
  if (!isEnumValue(OwnershipTypeSchema, input.ownershipType)) {
    out.push(issue("OWNERSHIP_TYPE_REQUIRED", "ownershipType", "taxation", "Ownership type required"))
  }
  if (!isEnumValue(PropertyUseSchema, input.propertyUse)) {
    out.push(issue("PROPERTY_USE_REQUIRED", "propertyUse", "taxation", "Property use required"))
  }
  if (!isEnumValue(PropertyTypeSchema, input.propertyType)) {
    out.push(issue("PROPERTY_TYPE_REQUIRED", "propertyType", "taxation", "Property type required"))
  }
  if (!isEnumValue(SituationSchema, input.situation)) {
    out.push(issue("SITUATION_REQUIRED", "situation", "taxation", "Situation is required."))
  }
  if (!isEnumValue(RoadTypeSchema, input.roadType)) {
    out.push(issue("ROAD_TYPE_REQUIRED", "roadType", "taxation", "Road type is required."))
  }
  if (!isEnumValue(TaxRateZoneSchema, input.taxRateZone)) {
    out.push(
      issue("TAX_RATE_ZONE_REQUIRED", "taxRateZone", "taxation", "Road size tax zone is required."),
    )
  }
  if (!isEnumValue(AssessmentYearSchema, input.assessmentYear)) {
    out.push(issue("ASSESSMENT_YEAR_REQUIRED", "assessmentYear", "taxation", "Assessment year is required."))
  }
  if (input.ownershipType === "JOINT" && (input.owners?.length ?? 0) === 0) {
    out.push(issue("JOINT_OWNER_REQUIRED", "owners", "owner", "Joint ownership needs at least one co-owner"))
  }
  if ((input.floorCount ?? 0) === 0) {
    out.push(issue("FLOOR_REQUIRED", "floors", "area", "Add at least one floor"))
  }
  if (input.latitude == null || input.longitude == null) {
    out.push(issue("GPS_REQUIRED", "gps", "gps", "GPS coordinates required"))
  }
  if (!input.hasFrontPhoto) {
    out.push(issue("FRONT_PHOTO_REQUIRED", "photos", "photos", "Front photo is required."))
  }
  if (input.waterConnection == null || !WATER_CONNECTIONS.has(input.waterConnection)) {
    out.push(
      issue(
        "WATER_CONNECTION_REQUIRED",
        "waterConnection",
        "services",
        "Please select Yes or No for municipal water connection.",
      ),
    )
  }
  if (input.sourceOfWater == null || !SOURCES_OF_WATER.has(input.sourceOfWater)) {
    out.push(issue("SOURCE_OF_WATER_REQUIRED", "sourceOfWater", "services", "Source of water is required."))
  }
  if (input.sanitationType == null || !SANITATION_TYPES.has(input.sanitationType)) {
    out.push(
      issue("SANITATION_REQUIRED", "sanitationType", "services", "Sanitation selection is required."),
    )
  }
  if (input.solidWasteCollection === null || input.solidWasteCollection === undefined) {
    out.push(
      issue(
        "SOLID_WASTE_REQUIRED",
        "solidWasteCollection",
        "services",
        "Please select Yes or No for solid waste collection.",
      ),
    )
  }
  return out
}

export function issuesForStep(
  issues: SurveySubmitIssue[],
  step: SurveySubmitStep,
): SurveySubmitIssue[] {
  return issues.filter((item) => item.step === step)
}

export function groupIssuesByStep(
  issues: SurveySubmitIssue[],
): Partial<Record<SurveySubmitStep, SurveySubmitIssue[]>> {
  const grouped: Partial<Record<SurveySubmitStep, SurveySubmitIssue[]>> = {}
  for (const item of issues) {
    const list = grouped[item.step] ?? []
    list.push(item)
    grouped[item.step] = list
  }
  return grouped
}
