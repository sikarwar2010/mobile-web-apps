import { describe, expect, it } from "@jest/globals"
import {
  collectSurveySubmitIssues,
  constructedYearSubmitError,
  indianMobileError,
  isOwnerNameUnavailable,
  isValidOwnerName,
  parseConstructedYearInput,
} from "./survey-submit.js"

const fixedNow = new Date("2026-06-15T12:00:00.000Z")

function complete(overrides: Parameters<typeof collectSurveySubmitIssues>[0] = {}) {
  return collectSurveySubmitIssues(
    {
      propertyId: "801262-001-00004-001-R",
      constructedYear: 1998,
      respondentName: "Rama Devi",
      relationshipWithOwner: "Self",
      houseDoorNo: "12/A",
      locality: "Civil Lines",
      colony: "Extension",
      ownershipType: "INDIVIDUAL",
      propertyUse: "RESIDENTIAL",
      propertyType: "RESIDENTIAL_SELF",
      situation: "MAIN_ROAD",
      roadType: "DAMBAR",
      taxRateZone: "BELOW_9M",
      assessmentYear: "AY_2026_2027",
      waterConnection: "YES",
      sourceOfWater: "GOVERNMENT_TAP",
      sanitationType: "SEPTIC_TANK",
      solidWasteCollection: true,
      latitude: 27.5,
      longitude: 78.6,
      floorCount: 1,
      hasFrontPhoto: true,
      owners: [
        {
          name: "Rama Devi",
          fatherOrHusbandName: "Ram Kumar",
          mobile: "9876543210",
        },
      ],
      ...overrides,
    },
    fixedNow,
  )
}

describe("constructed year", () => {
  it("requires a year when empty", () => {
    expect(constructedYearSubmitError(null, fixedNow)).toBe("Constructed year is required.")
    expect(constructedYearSubmitError(undefined, fixedNow)).toBe("Constructed year is required.")
  })

  it("rejects invalid and future years", () => {
    expect(constructedYearSubmitError(1799, fixedNow)).toBe("Enter a valid constructed year.")
    expect(constructedYearSubmitError(2027, fixedNow)).toBe("Constructed year cannot be in the future.")
    expect(constructedYearSubmitError(1998.5, fixedNow)).toBe("Enter a valid constructed year.")
  })

  it("accepts a valid year", () => {
    expect(constructedYearSubmitError(1998, fixedNow)).toBeUndefined()
    expect(constructedYearSubmitError(2026, fixedNow)).toBeUndefined()
  })

  it("parses typed year input", () => {
    expect(parseConstructedYearInput("", fixedNow)).toEqual({ year: null })
    expect(parseConstructedYearInput("19", fixedNow)).toEqual({ year: null, pending: true })
    expect(parseConstructedYearInput("abcd", fixedNow)).toEqual({
      year: null,
      error: "Enter a valid constructed year.",
    })
    expect(parseConstructedYearInput("2027", fixedNow)).toEqual({
      year: null,
      error: "Constructed year cannot be in the future.",
    })
    expect(parseConstructedYearInput("1998", fixedNow)).toEqual({ year: 1998 })
  })
})

describe("owner name and mobile", () => {
  it("accepts intentional N/A and rejects blank", () => {
    expect(isValidOwnerName("")).toBe(false)
    expect(isValidOwnerName("   ")).toBe(false)
    expect(isValidOwnerName("Rama")).toBe(true)
    expect(isValidOwnerName("N/A")).toBe(true)
    expect(isOwnerNameUnavailable("n/a")).toBe(true)
    expect(isOwnerNameUnavailable("")).toBe(false)
  })

  it("validates Indian mobile numbers", () => {
    expect(indianMobileError(null)).toBe("Enter a valid 10-digit mobile number.")
    expect(indianMobileError("123")).toBe("Enter a valid 10-digit mobile number.")
    expect(indianMobileError("5876543210")).toBe("Enter a valid 10-digit mobile number.")
    expect(indianMobileError("9876543210")).toBeUndefined()
    expect(indianMobileError("98765-43210")).toBeUndefined()
  })
})

describe("collectSurveySubmitIssues", () => {
  it("accepts a complete survey", () => {
    expect(complete()).toEqual([])
  })

  it("does not require old property number", () => {
    expect(complete().some((item) => item.field.includes("propertyIdOld"))).toBe(false)
  })

  it("flags constructed year when missing", () => {
    const issues = complete({ constructedYear: null })
    expect(issues.some((item) => item.message === "Constructed year is required.")).toBe(true)
  })

  it("flags respondent and relationship", () => {
    const issues = complete({ respondentName: "  ", relationshipWithOwner: null })
    expect(issues.some((item) => item.message === "Name of respondent is required.")).toBe(true)
    expect(issues.some((item) => item.message === "Relationship with owner is required.")).toBe(true)
  })

  it("accepts intentional N/A owner name and rejects blank", () => {
    expect(
      complete({
        owners: [{ name: "N/A", fatherOrHusbandName: "Ram", mobile: "9876543210" }],
      }),
    ).toEqual([])
    const blank = complete({
      owners: [{ name: "  ", fatherOrHusbandName: "Ram", mobile: "9876543210" }],
    })
    expect(blank.some((item) => item.message === "Owner name is required.")).toBe(true)
  })

  it("requires father/husband name and valid mobile per owner", () => {
    const issues = complete({
      owners: [{ name: "Rama", fatherOrHusbandName: "", mobile: "123" }],
    })
    expect(issues.some((item) => item.message === "Father/Husband name is required.")).toBe(true)
    expect(issues.some((item) => item.message === "Enter a valid 10-digit mobile number.")).toBe(true)
  })

  it("requires address fields", () => {
    const issues = complete({ houseDoorNo: null, locality: " ", colony: null })
    expect(issues.map((item) => item.message)).toEqual(
      expect.arrayContaining([
        "House number is required.",
        "Locality is required.",
        "Colony is required.",
      ]),
    )
  })

  it("requires taxation dropdowns", () => {
    const issues = complete({ situation: null, roadType: null, taxRateZone: null })
    expect(issues.map((item) => item.message)).toEqual(
      expect.arrayContaining([
        "Situation is required.",
        "Road type is required.",
        "Road size tax zone is required.",
      ]),
    )
  })

  it("accepts water NO and waste false; rejects unanswered", () => {
    expect(
      complete({ waterConnection: "NO", solidWasteCollection: false }),
    ).toEqual([])
    const issues = complete({ waterConnection: null, solidWasteCollection: null })
    expect(
      issues.some((item) => item.message === "Please select Yes or No for municipal water connection."),
    ).toBe(true)
    expect(
      issues.some((item) => item.message === "Please select Yes or No for solid waste collection."),
    ).toBe(true)
  })

  it("requires source of water and sanitation", () => {
    const issues = complete({ sourceOfWater: null, sanitationType: null })
    expect(issues.some((item) => item.message === "Source of water is required.")).toBe(true)
    expect(issues.some((item) => item.message === "Sanitation selection is required.")).toBe(true)
  })

  it("treats a partial draft as invalid for submit", () => {
    const issues = collectSurveySubmitIssues({}, fixedNow)
    expect(issues.length).toBeGreaterThan(5)
  })
})
