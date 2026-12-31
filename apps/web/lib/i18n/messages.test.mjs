import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { translate } from "./messages.ts"

describe("web rental and notification copy", () => {
  it("keeps English rental labels", () => {
    assert.equal(translate("en", "Tenant / Renter"), "Tenant / Renter")
    assert.equal(translate("en", "Tenant Name"), "Tenant Name")
    assert.equal(translate("en", "Monthly Rent"), "Monthly Rent")
  })

  it("uses किराएदार in Hindi", () => {
    assert.equal(translate("hi", "Tenant / Renter"), "किराएदार")
    assert.equal(translate("hi", "Tenant Name"), "किराएदार का नाम")
    assert.equal(translate("hi", "Monthly Rent"), "मासिक किराया")
    assert.equal(translate("hi", "Rental Details"), "किराए का विवरण")
    assert.equal(translate("hi", "Mark all as read"), "सभी को पढ़ा हुआ चिह्नित करें")
  })
})
