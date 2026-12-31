import { describe, expect, it, jest } from "@jest/globals"
import { fanOutSurveyNotifications } from "./notification-fanout.js"

describe("notification fan-out", () => {
  it("does not notify on autosave or technical actions", async () => {
    const db = {
      survey: { findFirst: jest.fn() },
      userTenantRole: { findMany: jest.fn() },
      notification: { createMany: jest.fn() },
    }
    await fanOutSurveyNotifications(db as never, {
      surveyId: "s1",
      action: "UPDATED",
      eventType: "SURVEY_UPDATED",
      eventId: "e1",
      actorId: "u1",
    })
    expect(db.notification.createMany).not.toHaveBeenCalled()
  })

  it("notifies the survey owner and in-scope QC reviewers on submit", async () => {
    const db = {
      survey: {
        findFirst: jest.fn().mockResolvedValue({
          id: "s1",
          propertyId: "P-1",
          createdById: "surveyor-1",
          assignedToId: "surveyor-1",
          stateId: "st",
          districtId: "d",
          ulbId: "u",
          wardId: "w",
        } as never),
      },
      userTenantRole: {
        findMany: jest.fn().mockResolvedValue([
          {
            userId: "qc-1",
            stateId: null,
            districtId: null,
            ulbId: "u",
            wardId: null,
            role: { name: "QC_SUPERVISOR" },
          },
          {
            userId: "qc-other",
            stateId: null,
            districtId: null,
            ulbId: "other",
            wardId: null,
            role: { name: "QC_SUPERVISOR" },
          },
        ] as never),
      },
      notification: { createMany: jest.fn().mockResolvedValue({ count: 2 } as never) },
    }
    await fanOutSurveyNotifications(db as never, {
      surveyId: "s1",
      action: "SUBMITTED",
      eventType: "SURVEY_SUBMITTED",
      eventId: "audit-1",
      actorId: "surveyor-1",
    })
    expect(db.notification.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skipDuplicates: true,
        data: expect.arrayContaining([
          expect.objectContaining({ userId: "qc-1", eventId: "audit-1", type: "SURVEY_SUBMITTED" }),
        ]),
      })
    )
    const rows = (db.notification.createMany.mock.calls[0] as [{ data: Array<{ userId: string }> }])[0].data
    expect(rows.map(row => row.userId).sort()).toEqual(["qc-1"])
  })

  it("skips duplicate inbox rows for the same business event", async () => {
    const db = {
      survey: {
        findFirst: jest.fn().mockResolvedValue({
          id: "s1",
          propertyId: "P-1",
          createdById: "surveyor-1",
          assignedToId: "surveyor-1",
          stateId: "st",
          districtId: "d",
          ulbId: "u",
          wardId: "w",
        } as never),
      },
      userTenantRole: { findMany: jest.fn().mockResolvedValue([] as never) },
      notification: { createMany: jest.fn().mockResolvedValue({ count: 0 } as never) },
    }
    const input = {
      surveyId: "s1",
      action: "REJECTED",
      eventType: "SURVEY_REJECTED",
      eventId: "audit-reject-1",
      actorId: "qc-1",
      remarks: "Fix owner",
    }
    await fanOutSurveyNotifications(db as never, input)
    await fanOutSurveyNotifications(db as never, input)
    expect(db.notification.createMany).toHaveBeenCalledTimes(2)
    expect(db.notification.createMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        skipDuplicates: true,
        data: [expect.objectContaining({ userId: "surveyor-1", eventId: "audit-reject-1" })],
      })
    )
  })
})
