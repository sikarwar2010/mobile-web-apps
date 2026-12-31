import { describe, expect, it } from "@jest/globals"
import { eventTypeForAction, isHiddenTechnicalAuditAction } from "./survey-audit-events.js"

describe("business audit event mapping", () => {
  it("maps create, update, submit, reject, and approve to distinct events", () => {
    expect(eventTypeForAction("CREATED")).toBe("SURVEY_CREATED")
    expect(eventTypeForAction("UPDATED")).toBe("SURVEY_UPDATED")
    expect(eventTypeForAction("SUBMITTED", "IN_PROGRESS")).toBe("SURVEY_SUBMITTED")
    expect(eventTypeForAction("SUBMITTED", "REOPENED")).toBe("SURVEY_RESUBMITTED")
    expect(eventTypeForAction("REJECTED")).toBe("SURVEY_REJECTED")
    expect(eventTypeForAction("APPROVED")).toBe("SURVEY_APPROVED")
    expect(eventTypeForAction("REOPENED")).toBe("SURVEY_REOPENED")
    expect(eventTypeForAction("IMPORTED")).toBe("SURVEY_IMPORTED")
    expect(eventTypeForAction("DELETED")).toBe("SURVEY_DELETED")
  })

  it("hides rental and import-retry noise from the business timeline", () => {
    expect(isHiddenTechnicalAuditAction("RENTAL_CREATED")).toBe(true)
    expect(isHiddenTechnicalAuditAction("RENTAL_UPDATED")).toBe(true)
    expect(isHiddenTechnicalAuditAction("RENTAL_DELETED")).toBe(true)
    expect(isHiddenTechnicalAuditAction("IMPORT_UPDATED")).toBe(true)
    expect(isHiddenTechnicalAuditAction("CREATED")).toBe(false)
  })
})
