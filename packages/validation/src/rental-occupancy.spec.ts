import { describe, expect, it } from "@jest/globals"
import {
  importedRentalFromRow,
  importedRentalsFromSurveyRow,
  monthlyRentError,
  occupancyShowsTenants,
  occupancyStatusFromImport,
  resolveImportedOccupancy,
  summarizeRecordedRents,
} from "./rental-occupancy.js"

describe("rental occupancy totals", () => {
  it("sums known monthly rents with decimal arithmetic", () => {
    const totals = summarizeRecordedRents(["6000.00", "4500.00"])
    expect(totals.monthlyTotal).toBe("10500.00")
    expect(totals.annualizedTotal).toBe("126000.00")
    expect(totals.partial).toBe(false)
  })

  it("keeps unknown rents null and labels partial totals", () => {
    const totals = summarizeRecordedRents(["6000.00", null, ""])
    expect(totals.monthlyTotal).toBe("6000.00")
    expect(totals.annualizedTotal).toBe("72000.00")
    expect(totals.unknownCount).toBe(2)
    expect(totals.partial).toBe(true)
  })

  it("does not convert missing rents to zero", () => {
    const totals = summarizeRecordedRents([null, undefined, ""])
    expect(totals.monthlyTotal).toBeNull()
    expect(totals.annualizedTotal).toBeNull()
  })

  it("rejects negative rent and more than two decimals", () => {
    expect(monthlyRentError("-1")).toMatch(/negative/)
    expect(monthlyRentError("10.123")).toMatch(/two decimal/)
    expect(monthlyRentError(null)).toBeNull()
  })

  it("shows tenant fields only for rented occupancy", () => {
    expect(occupancyShowsTenants("NOT_RECORDED")).toBe(false)
    expect(occupancyShowsTenants("OWNER_OCCUPIED")).toBe(false)
    expect(occupancyShowsTenants("FULLY_RENTED")).toBe(true)
    expect(occupancyShowsTenants("PARTIALLY_RENTED")).toBe(true)
  })

  it("parses optional occupancy labels from import workbooks", () => {
    expect(occupancyStatusFromImport("")).toBe("NOT_RECORDED")
    expect(occupancyStatusFromImport("Fully rented")).toBe("FULLY_RENTED")
    expect(occupancyStatusFromImport("PARTIALLY_RENTED")).toBe("PARTIALLY_RENTED")
  })

  it("keeps missing monthly rent null on imported tenant rows", () => {
    expect(importedRentalFromRow({ "Tenant Name": "Ravi" })?.monthlyRent).toBeNull()
    expect(importedRentalFromRow({ "किराएदार का नाम": "रवि", "मासिक किराया": "4500" })?.tenantName).toBe("रवि")
    expect(importedRentalsFromSurveyRow({ "Tenant Name": "A; B", "Monthly Rent": "6000; 4500" })).toHaveLength(2)
    expect(resolveImportedOccupancy("Not recorded", 1)).toBe("PARTIALLY_RENTED")
  })
})
