import { describe, expect, it, jest } from "@jest/globals"
import { createSurveyAuditRow } from "./survey-audit-write.js"

describe("createSurveyAuditRow", () => {
  it("inserts only pre-migration survey_audits columns", async () => {
    const db = {
      $executeRawUnsafe: jest.fn().mockResolvedValue(1 as never),
    }

    const result = await createSurveyAuditRow(db, {
      surveyId: "survey-1",
      action: "APPROVED",
      changedBy: "user-1",
      oldValue: { surveyStatus: "SUBMITTED" },
      newValue: { surveyStatus: "APPROVED" },
      actorDisplayName: "Priya QC",
      actorRole: "QC_SUPERVISOR",
    })

    expect(result.id).toMatch(/^c[a-f0-9]+$/)
    const insertCall = db.$executeRawUnsafe.mock.calls.find(
      call => typeof call[0] === "string" && call[0].includes('INSERT INTO "survey_audits"')
    )
    expect(insertCall).toBeDefined()
    const [
      sql,
      id,
      surveyId,
      action,
      oldJson,
      newJson,
      changedBy,
      changedAt,
      _eventType,
      _source,
      _operationId,
      _previousStatus,
      _newStatus,
      actorDisplayName,
      actorRole,
    ] = insertCall as unknown[]
    void _eventType
    void _source
    void _operationId
    void _previousStatus
    void _newStatus
    expect(sql).toContain('"changedAt"')
    expect(sql).not.toContain("sourceEventId")
    expect(sql).not.toContain("createdAt")
    expect(sql).toContain("actorDisplayName")
    expect(sql).toContain("operationId")
    expect(id).toBe(result.id)
    expect(surveyId).toBe("survey-1")
    expect(action).toBe("APPROVED")
    expect(oldJson).toContain("SUBMITTED")
    expect(newJson).toContain("APPROVED")
    expect(changedBy).toBe("user-1")
    expect(changedAt).toBeInstanceOf(Date)
    expect(actorDisplayName).toBe("Priya QC")
    expect(actorRole).toBe("QC_SUPERVISOR")
  })
})
