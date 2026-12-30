import { describe, expect, it } from "@jest/globals"
import { displayPrimaryOwnerName, resolvePrimaryOwnerName } from "./primary-owner.util.js"

describe("resolvePrimaryOwnerName", () => {
  it("prefers the first co-owner name", () => {
    expect(resolvePrimaryOwnerName([{ name: "Ramjeet Shaky" }, { name: "Other" }], "Kishan", "Son")).toBe(
      "Ramjeet Shaky"
    )
  })

  it("does not fall back to respondent when relationship is not owner", () => {
    expect(resolvePrimaryOwnerName([], "Kishan", "Son")).toBeNull()
    expect(resolvePrimaryOwnerName([{ name: "  " }, { name: "Other" }], "Kishan", "Tenant")).toBe("Other")
  })

  it("falls back to respondent when relationship confirms ownership", () => {
    expect(resolvePrimaryOwnerName(null, "Kishan", "Self")).toBe("Kishan")
    expect(resolvePrimaryOwnerName(undefined, "Kishan", "Owner")).toBe("Kishan")
  })

  it("returns null when ownership is unknown", () => {
    expect(resolvePrimaryOwnerName([], null)).toBeNull()
    expect(resolvePrimaryOwnerName([{ name: "" }], "  ", "Son")).toBeNull()
  })

  it("displays Not recorded when ownership is unknown", () => {
    expect(displayPrimaryOwnerName([], "Tarun Sikarwar", "Son")).toBe("Not recorded")
  })
})
