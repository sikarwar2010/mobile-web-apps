import { describe, expect, it } from "@jest/globals"
import { formatPrimaryOwnerName, isRespondentOwnerRelationship, resolvePrimaryOwnerName } from "./primary-owner.js"

describe("resolvePrimaryOwnerName", () => {
  it("uses the first non-blank co-owner ordered by ownerIndex", () => {
    expect(
      resolvePrimaryOwnerName({
        coOwners: [
          { name: "Second", ownerIndex: 2 },
          { name: "Dhyan Pal Singh", ownerIndex: 1 },
        ],
        respondentName: "Tarun Sikarwar",
        relationshipWithOwner: "Son",
      })
    ).toBe("Dhyan Pal Singh")
  })

  it("does not treat a son respondent as the owner", () => {
    expect(
      resolvePrimaryOwnerName({
        coOwners: [],
        respondentName: "Tarun Sikarwar",
        relationshipWithOwner: "Son",
      })
    ).toBeNull()
  })

  it("falls back to respondent only when relationship is Self or Owner", () => {
    expect(
      resolvePrimaryOwnerName({
        coOwners: [],
        respondentName: "Dhyan Pal Singh",
        relationshipWithOwner: "Self",
      })
    ).toBe("Dhyan Pal Singh")
    expect(
      resolvePrimaryOwnerName({
        coOwners: [{ name: "  " }],
        respondentName: "Dhyan Pal Singh",
        relationshipWithOwner: "Owner",
      })
    ).toBe("Dhyan Pal Singh")
  })

  it("never uses tenant or caretaker respondents as owners", () => {
    expect(
      resolvePrimaryOwnerName({
        respondentName: "Tenant Person",
        relationshipWithOwner: "Tenant",
      })
    ).toBeNull()
    expect(
      resolvePrimaryOwnerName({
        respondentName: "Caretaker Person",
        relationshipWithOwner: "Caretaker",
      })
    ).toBeNull()
  })

  it("formats unknown ownership as Not recorded", () => {
    expect(formatPrimaryOwnerName({ respondentName: "Tarun", relationshipWithOwner: "Son" })).toBe("Not recorded")
  })

  it("recognizes owner relationships case-insensitively", () => {
    expect(isRespondentOwnerRelationship(" SELF ")).toBe(true)
    expect(isRespondentOwnerRelationship("Wife")).toBe(false)
  })
})
