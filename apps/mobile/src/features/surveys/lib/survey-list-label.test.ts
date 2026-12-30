import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { surveyListLabel } from "./survey-list-label.ts"

describe("surveyListLabel", () => {
  it("hides a temporary mobile id and leads with the house number", () => {
    const actual = surveyListLabel({
      propertyId: "TEMP-MOBILE-D6B16C44C0E34872",
      houseDoorNo: "48-A",
      respondentName: "Rama Devi",
      relationshipWithOwner: "Self",
      wardNumber: "1",
    })
    assert.deepEqual(actual, { title: "48-A", subtitle: "Rama Devi · Ward 1" })
  })

  it("uses the legal owner when the house number is missing", () => {
    const actual = surveyListLabel({
      propertyId: "TEMP-MOBILE-0F8FAD5BD9CB469F",
      houseDoorNo: "  ",
      respondentName: "Tarun Sikarwar",
      relationshipWithOwner: "Son",
      wardNumber: "12",
      coOwners: [{ name: "Dhyan Pal Singh", ownerIndex: 1 }],
    })
    assert.deepEqual(actual, { title: "Dhyan Pal Singh", subtitle: "Ward 12" })
  })

  it("does not treat a son respondent as the owner", () => {
    const actual = surveyListLabel({
      propertyId: "TEMP-MOBILE-0F8FAD5BD9CB469F",
      houseDoorNo: null,
      respondentName: "Tarun Sikarwar",
      relationshipWithOwner: "Son",
      wardNumber: null,
    })
    assert.deepEqual(actual, { title: "Not recorded", subtitle: "Ward —" })
  })

  it("shows the generated property id once it exists", () => {
    const actual = surveyListLabel({
      propertyId: "801262-001-00747-001-R",
      houseDoorNo: "48-A",
      respondentName: "Tarun Sikarwar",
      relationshipWithOwner: "Son",
      wardNumber: "1",
      coOwners: [{ name: "Dhyan Pal Singh", ownerIndex: 1 }],
    })
    assert.deepEqual(actual, {
      title: "801262-001-00747-001-R",
      subtitle: "48-A · Dhyan Pal Singh · Ward 1",
    })
  })
})
