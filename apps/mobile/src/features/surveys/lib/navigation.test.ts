import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { SurveyEditableFields } from "../types.ts"
import {
  SECTION_BLOCKED_MESSAGE,
  canAdvanceFromStep,
  canSelectStep,
  nextStepId,
  overallCompletionPercent,
  previousStepId,
  stepOrdinal,
} from "./navigation.ts"
import { stepProgress, type StepId, type SurveySnapshot } from "./requirements.ts"

function fields(overrides: Partial<SurveyEditableFields> = {}): SurveyEditableFields {
  return {
    propertyId: "P-1",
    wardId: "w1",
    parcelNumber: null,
    sectorNo: null,
    constructedYear: null,
    isSlum: false,
    unitSubNo: null,
    propertyIdOld: null,
    respondentName: null,
    relationshipWithOwner: null,
    mobileNumber: null,
    alternateMobile: null,
    familySize: null,
    occupancyStatus: "NOT_RECORDED",
    houseDoorNo: null,
    locality: null,
    colony: null,
    city: null,
    pinCode: null,
    ownershipType: null,
    propertyUse: null,
    propertyType: null,
    situation: null,
    roadType: null,
    taxRateZone: null,
    assessmentYear: "AY_2026_2027",
    plotAreaSqFt: null,
    plinthAreaSqFt: null,
    waterConnection: null,
    sourceOfWater: null,
    sanitationType: null,
    solidWasteCollection: null,
    latitude: null,
    longitude: null,
    gpsAccuracyMeters: null,
    capturedAt: null,
    ...overrides,
  }
}

function snapshot(overrides: Partial<SurveySnapshot> = {}): SurveySnapshot {
  return {
    ...fields(),
    wardLabel: "1 · Ward One",
    floorCount: 0,
    coOwnerCount: 0,
    owners: [],
    uploadedPhotoTypes: [],
    ...overrides,
  }
}

describe("survey navigation", () => {
  it("keeps chip jumps free (existing field workflow)", () => {
    const progress = stepProgress(snapshot())
    assert.equal(canSelectStep("property", "gps", progress).allowed, true)
    assert.equal(canSelectStep("gps", "property", progress).allowed, true)
  })

  it("blocks Next on Property until parcel and unit are valid", () => {
    const progress = stepProgress(snapshot({ parcelNumber: null, unitSubNo: null }))
    const gate = canAdvanceFromStep("property", progress)
    assert.equal(gate.allowed, false)
    if (!gate.allowed) assert.equal(gate.reason, SECTION_BLOCKED_MESSAGE)
  })

  it("blocks Next on Property when parcel or unit is shorter than required", () => {
    const progress = stepProgress(snapshot({ parcelNumber: "747", unitSubNo: "01" }))
    const gate = canAdvanceFromStep("property", progress)
    assert.equal(gate.allowed, false)
    assert.ok(progress.property.missing.includes("Type 5 digits."))
    assert.ok(progress.property.missing.includes("Type 3 digits."))
  })

  it("blocks Next on Property until constructed year is set", () => {
    const progress = stepProgress(snapshot({ parcelNumber: "00747", unitSubNo: "001", constructedYear: null }))
    const gate = canAdvanceFromStep("property", progress)
    assert.equal(gate.allowed, false)
    assert.ok(progress.property.missing.includes("Constructed year is required."))
  })

  it("allows Next on Property when ward, parcel, unit, and constructed year are valid", () => {
    const progress = stepProgress(snapshot({ parcelNumber: "00747", unitSubNo: "001", constructedYear: 1998 }))
    assert.equal(canAdvanceFromStep("property", progress).allowed, true)
  })

  it("blocks Next on Taxation until ownership, use, type, and road fields are set", () => {
    const progress = stepProgress(
      snapshot({
        parcelNumber: "00747",
        unitSubNo: "001",
        constructedYear: 1998,
        ownershipType: null,
        propertyUse: null,
        propertyType: null,
        situation: null,
        roadType: null,
        taxRateZone: null,
        propertyId: " ",
      })
    )
    const gate = canAdvanceFromStep("taxation", progress)
    assert.equal(gate.allowed, false)
    if (!gate.allowed) assert.equal(gate.reason, SECTION_BLOCKED_MESSAGE)
    assert.ok(progress.taxation.missing.some((message) => message.includes("Ownership type")))
    assert.ok(progress.taxation.missing.some((message) => message.includes("Property use")))
    assert.ok(progress.taxation.missing.includes("Situation is required."))
    assert.ok(progress.taxation.missing.includes("Road type is required."))
  })

  it("allows Next when current step has no submit blockers", () => {
    const progress = stepProgress(
      snapshot({
        parcelNumber: "00747",
        unitSubNo: "001",
        constructedYear: 1998,
        ownershipType: "INDIVIDUAL",
        propertyUse: "RESIDENTIAL",
        propertyType: "RESIDENTIAL_SELF",
        situation: "MAIN_ROAD",
        roadType: "DAMBAR",
        taxRateZone: "BELOW_9M",
        relationshipWithOwner: "Self",
        floorCount: 1,
        latitude: 1,
        longitude: 2,
        uploadedPhotoTypes: ["FRONT"],
      })
    )
    assert.equal(canAdvanceFromStep("property", progress).allowed, true)
  })

  it("blocks Next on services until Yes/No and dropdowns are answered", () => {
    const progress = stepProgress(snapshot({ waterConnection: null, solidWasteCollection: null }))
    assert.equal(canAdvanceFromStep("services", progress).allowed, false)
    assert.ok(progress.services.missing.includes("Please select Yes or No for municipal water connection."))
    const answered = stepProgress(
      snapshot({
        waterConnection: "NO",
        sourceOfWater: "BOREWELL",
        sanitationType: "SEPTIC_TANK",
        solidWasteCollection: false,
      })
    )
    assert.equal(canAdvanceFromStep("services", answered).allowed, true)
  })

  it("computes ordinals and neighbors", () => {
    assert.deepEqual(stepOrdinal("start"), { index: 1, total: 11, label: "Step 1 of 11" })
    assert.equal(nextStepId("start"), "property")
    assert.equal(previousStepId("property"), "start")
    assert.equal(nextStepId("owner"), "rental")
    assert.equal(nextStepId("rental"), "address")
    assert.equal(nextStepId("photos"), "review")
    assert.equal(nextStepId("review"), null)
    assert.equal(previousStepId("start"), null)
  })

  it("reports overall completion percent", () => {
    const empty = overallCompletionPercent(stepProgress(snapshot({ propertyId: "" })))
    const fuller = overallCompletionPercent(
      stepProgress(
        snapshot({
          ownershipType: "INDIVIDUAL",
          propertyUse: "RESIDENTIAL",
          propertyType: "RESIDENTIAL_SELF",
          floorCount: 1,
          latitude: 1,
          longitude: 2,
          uploadedPhotoTypes: ["FRONT", "SIDE"],
        })
      )
    )
    assert.ok(empty >= 0 && empty <= 100)
    assert.ok(fuller > empty)
  })

  it("lists every StepId for exhaustiveness of neighbors", () => {
    const steps: StepId[] = [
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
    ]
    assert.equal(steps.length, 11)
  })
})
