export const OCCUPANCY_STATUSES = ["NOT_RECORDED", "OWNER_OCCUPIED", "FULLY_RENTED", "PARTIALLY_RENTED"] as const

export type OccupancyStatus = (typeof OCCUPANCY_STATUSES)[number]

export const OCCUPANCY_STATUS_LABELS: Record<OccupancyStatus, string> = {
  NOT_RECORDED: "Not recorded",
  OWNER_OCCUPIED: "Owner occupied / Not rented",
  FULLY_RENTED: "Fully rented",
  PARTIALLY_RENTED: "Partially rented",
}

export function isOccupancyStatus(value: unknown): value is OccupancyStatus {
  return typeof value === "string" && (OCCUPANCY_STATUSES as readonly string[]).includes(value)
}

export function occupancyShowsTenants(status: OccupancyStatus | null | undefined): boolean {
  return status === "FULLY_RENTED" || status === "PARTIALLY_RENTED"
}

const RENT_PATTERN = /^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/

/** Parse a monthly rent into integer paise. Null/blank stays unknown. */
export function parseMonthlyRentPaise(value: unknown): bigint | null {
  if (value === null || value === undefined || value === "") return null
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return null
    const scaled = Math.round(value * 100)
    if (Math.abs(value * 100 - scaled) > 1e-6) return null
    return BigInt(scaled)
  }
  const candidate = String(value).trim()
  if (!RENT_PATTERN.test(candidate)) return null
  const [whole, fraction = ""] = candidate.split(".")
  return BigInt(whole ?? "0") * 100n + BigInt((fraction + "00").slice(0, 2))
}

export function monthlyRentError(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null
  if (typeof value === "number" && value < 0) return "Monthly rent cannot be negative"
  if (typeof value === "string" && value.trim().startsWith("-")) return "Monthly rent cannot be negative"
  if (parseMonthlyRentPaise(value) === null)
    return "Monthly rent must be a non-negative amount with at most two decimal places"
  return null
}

export function paiseToMoneyString(paise: bigint): string {
  const negative = paise < 0n
  const abs = negative ? -paise : paise
  const whole = abs / 100n
  const fraction = abs % 100n
  const formatted = `${whole.toString()}.${fraction.toString().padStart(2, "0")}`
  return negative ? `-${formatted}` : formatted
}

export type RentTotal = {
  /** Sum of known monthly rents, or null when every amount is unknown. */
  monthlyTotal: string | null
  annualizedTotal: string | null
  knownCount: number
  unknownCount: number
  partial: boolean
}

export function summarizeRecordedRents(monthlyRents: ReadonlyArray<unknown>): RentTotal {
  let knownCount = 0
  let unknownCount = 0
  let totalPaise = 0n
  for (const rent of monthlyRents) {
    const paise = parseMonthlyRentPaise(rent)
    if (paise === null) {
      unknownCount += 1
      continue
    }
    knownCount += 1
    totalPaise += paise
  }
  if (knownCount === 0) {
    return {
      monthlyTotal: null,
      annualizedTotal: null,
      knownCount,
      unknownCount,
      partial: unknownCount > 0,
    }
  }
  return {
    monthlyTotal: paiseToMoneyString(totalPaise),
    annualizedTotal: paiseToMoneyString(totalPaise * 12n),
    knownCount,
    unknownCount,
    partial: unknownCount > 0,
  }
}

export function tenantNameError(value: unknown): string | null {
  if (value === null || value === undefined) return "Tenant name is required"
  const name = String(value).trim()
  if (!name) return "Tenant name is required"
  if (name.length > 200) return "Tenant name must be 200 characters or fewer"
  return null
}

const OCCUPANCY_IMPORT_ALIASES: Record<string, OccupancyStatus> = {
  "not recorded": "NOT_RECORDED",
  not_recorded: "NOT_RECORDED",
  "owner occupied / not rented": "OWNER_OCCUPIED",
  "owner occupied": "OWNER_OCCUPIED",
  "not rented": "OWNER_OCCUPIED",
  owner_occupied: "OWNER_OCCUPIED",
  "fully rented": "FULLY_RENTED",
  fully_rented: "FULLY_RENTED",
  "partially rented": "PARTIALLY_RENTED",
  partially_rented: "PARTIALLY_RENTED",
}

/** Optional import occupancy. Blank or unknown labels stay NOT_RECORDED. */
export function occupancyStatusFromImport(raw: unknown): OccupancyStatus {
  if (raw === null || raw === undefined) return "NOT_RECORDED"
  const value = String(raw).trim()
  if (!value) return "NOT_RECORDED"
  if (isOccupancyStatus(value)) return value
  return OCCUPANCY_IMPORT_ALIASES[value.toLowerCase().replaceAll("_", " ")] ?? "NOT_RECORDED"
}

export type ImportedRental = {
  tenantName: string
  monthlyRent: string | null
  rentedPortion: string | null
  tenantMobile: string | null
  tenancyStartDate: string | null
  remarks: string | null
}

function firstImportValue(row: Record<string, string | undefined>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = row[key]?.trim()
    if (value) return value
  }
  const normalized = new Map(
    Object.entries(row).map(([header, value]) => [header.trim().toLowerCase().replace(/\s+/g, " "), value])
  )
  for (const key of keys) {
    const value = normalized.get(key.trim().toLowerCase().replace(/\s+/g, " "))?.trim()
    if (value) return value
  }
  return undefined
}

/** Parse one optional rental row. Missing tenant name yields null so legacy workbooks stay valid. */
export function importedRentalFromRow(row: Record<string, string | undefined>): ImportedRental | null {
  const tenantName = firstImportValue(row, ["Tenant Name", "Tenant", "किराएदार का नाम", "किराएदार"])
  if (!tenantName) return null
  const monthlyRaw = firstImportValue(row, ["Monthly Rent", "Rent", "मासिक किराया"])
  return {
    tenantName,
    monthlyRent: monthlyRaw && monthlyRentError(monthlyRaw) === null ? monthlyRaw : null,
    rentedPortion: firstImportValue(row, ["Rented Portion", "Portion"]) ?? null,
    tenantMobile: firstImportValue(row, ["Tenant Mobile", "Tenant Mobile Number"]) ?? null,
    tenancyStartDate: firstImportValue(row, ["Tenancy Start Date", "Start Date"]) ?? null,
    remarks: firstImportValue(row, ["Rental Remarks", "Remarks"]) ?? null,
  }
}

/** Inline Surveys-sheet tenant columns. Semicolon-separated names support multiple tenants. */
export function importedRentalsFromSurveyRow(row: Record<string, string | undefined>): ImportedRental[] {
  const names = firstImportValue(row, ["Tenant Name", "Tenant Names", "Tenant", "किराएदार का नाम", "किराएदार"])
  if (!names) return []
  const rents = (firstImportValue(row, ["Monthly Rent", "मासिक किराया"]) ?? "").split(";")
  const portions = (firstImportValue(row, ["Rented Portion"]) ?? "").split(";")
  const mobiles = (firstImportValue(row, ["Tenant Mobile"]) ?? "").split(";")
  return names
    .split(";")
    .map((name) => name.trim())
    .filter(Boolean)
    .map((tenantName, index) => {
      const monthlyRaw = rents[index]?.trim() ?? ""
      return {
        tenantName,
        monthlyRent: monthlyRaw && monthlyRentError(monthlyRaw) === null ? monthlyRaw : null,
        rentedPortion: portions[index]?.trim() || null,
        tenantMobile: mobiles[index]?.trim() || null,
        tenancyStartDate: firstImportValue(row, ["Tenancy Start Date"]) ?? null,
        remarks: firstImportValue(row, ["Rental Remarks"]) ?? null,
      }
    })
}

export function resolveImportedOccupancy(occupancyRaw: unknown, rentalCount: number): OccupancyStatus {
  const occupancy = occupancyStatusFromImport(occupancyRaw)
  if (rentalCount > 0 && !occupancyShowsTenants(occupancy)) return "PARTIALLY_RENTED"
  return occupancy
}
