/**
 * Lightweight field validators for mobile survey UX.
 * Parcel and unit lengths match the Property ID segments (5 and 3 digits).
 * Constructed year and Indian mobile rules come from `@workspace/validation`.
 */

import {
  constructedYearSubmitError,
  indianMobileError,
  MIN_CONSTRUCTED_YEAR,
  parseConstructedYearInput,
} from "@workspace/validation"

export { MIN_CONSTRUCTED_YEAR }

export function constructedYearError(value: number | null): string | undefined {
  if (value === null) return undefined
  return constructedYearSubmitError(value)
}

export function constructedYearRequiredError(value: number | null): string | undefined {
  return constructedYearSubmitError(value)
}

export function parseConstructedYear(value: string): { year: number | null; error?: string; pending?: boolean } {
  return parseConstructedYearInput(value)
}

export const PARCEL_NUMBER_ERROR = "Type 5 digits."
export const UNIT_NUMBER_ERROR = "Type 3 digits."
export const PARCEL_NUMBER_TOO_LONG = "Parcel number cannot be more than 5 digits."
export const UNIT_NUMBER_TOO_LONG = "Unit number cannot be more than 3 digits."

/** Keeps only digits. Does not truncate; callers validate length. */
export function digitsOnly(value: string): string {
  return value.replace(/\D/g, "")
}

export function parcelNumberError(value: string | null): string | undefined {
  if (value === null || value.trim() === "") return PARCEL_NUMBER_ERROR
  if (!/^\d+$/.test(value)) return PARCEL_NUMBER_ERROR
  if (value.length > 5) return PARCEL_NUMBER_TOO_LONG
  if (value.length !== 5) return PARCEL_NUMBER_ERROR
  return undefined
}

export function unitNumberError(value: string | null): string | undefined {
  if (value === null || value.trim() === "") return UNIT_NUMBER_ERROR
  if (!/^\d+$/.test(value)) return UNIT_NUMBER_ERROR
  if (value.length > 3) return UNIT_NUMBER_TOO_LONG
  if (value.length !== 3) return UNIT_NUMBER_ERROR
  return undefined
}

export function pinCodeError(value: string | null): string | undefined {
  if (value === null || value.trim() === "") return undefined
  const trimmed = value.trim()
  if (!/^\d{6}$/.test(trimmed)) return "PIN must be 6 digits"
  return undefined
}

/**
 * Optional phone: empty is fine; filled values must be a valid Indian mobile.
 * Use `indianMobileRequiredError` when the field is mandatory.
 */
export function phoneError(value: string | null): string | undefined {
  if (value === null || value.trim() === "") return undefined
  return indianMobileError(value)
}

export function indianMobileRequiredError(value: string | null | undefined): string | undefined {
  return indianMobileError(value)
}
