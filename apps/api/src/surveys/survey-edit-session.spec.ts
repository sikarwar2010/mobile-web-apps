import { describe, expect, it, jest } from "@jest/globals"
import { completeEditSession, recordEditSessionDiff } from "./survey-edit-session.js"

const user = {
  id: "u1",
  clerkUserId: "clerk",
  email: "a@b.c",
  fullName: "Asha",
  phone: null,
  isActive: true,
  permissions: [],
  tenantRoles: [
    {
      id: "r1",
      roleId: "role",
      roleName: "SURVEYOR",
      permissions: [],
      stateId: null,
      districtId: null,
      ulbId: null,
      wardId: null,
      isActive: true,
    },
  ],
}

function makeTx(session: Record<string, unknown> | null, existingAudit: { id: string } | null = null) {
  return {
    surveyEditSession: {
      findUnique: jest.fn().mockResolvedValue(session as never),
      findMany: jest.fn().mockResolvedValue([] as never),
      create: jest.fn().mockResolvedValue({} as never),
      update: jest.fn().mockResolvedValue({} as never),
    },
    surveyAudit: {
      findFirst: jest.fn().mockResolvedValue(existingAudit as never),
    },
    $executeRawUnsafe: jest.fn().mockResolvedValue(1 as never),
    survey: { findFirst: jest.fn().mockResolvedValue(null as never) },
    userTenantRole: { findMany: jest.fn().mockResolvedValue([] as never) },
    notification: { createMany: jest.fn().mockResolvedValue({ count: 0 } as never) },
  }
}

describe("survey edit sessions", () => {
  it("creates a session and merges later diffs for the same operationId", async () => {
    const tx = makeTx(null)
    await recordEditSessionDiff(tx as never, {
      surveyId: "s1",
      actorId: "u1",
      operationId: "op-1",
      source: "MOBILE",
      previous: { ownerName: "A" },
      patch: { ownerName: "B" },
    })
    expect(tx.surveyEditSession.create).toHaveBeenCalled()

    const existing = makeTx({
      id: "sess-1",
      surveyId: "s1",
      actorId: "u1",
      operationId: "op-1",
      source: "MOBILE",
      changedFields: [{ field: "ownerName", from: "A", to: "B" }],
      completedAt: null,
      lastActivityAt: new Date(),
    })
    await recordEditSessionDiff(existing as never, {
      surveyId: "s1",
      actorId: "u1",
      operationId: "op-1",
      source: "MOBILE",
      previous: { mobileNumber: "1" },
      patch: { mobileNumber: "2" },
    })
    expect(existing.surveyEditSession.update).toHaveBeenCalled()
  })

  it("writes one SURVEY_UPDATED event when a non-empty session completes", async () => {
    const tx = makeTx({
      id: "sess-1",
      surveyId: "s1",
      actorId: "u1",
      operationId: "op-1",
      source: "MOBILE",
      changedFields: [{ field: "ownerName", from: "A", to: "B" }],
      completedAt: null,
      lastActivityAt: new Date(),
    })
    const result = await completeEditSession(tx as never, {
      surveyId: "s1",
      operationId: "op-1",
      user,
      surveyStatus: "IN_PROGRESS",
    })
    expect(result.written).toBe(true)
    expect(tx.$executeRawUnsafe).toHaveBeenCalled()
  })

  it("does not duplicate an update when the same operationId already has an audit row", async () => {
    const tx = makeTx(
      {
        id: "sess-1",
        surveyId: "s1",
        actorId: "u1",
        operationId: "op-1",
        source: "MOBILE",
        changedFields: [{ field: "ownerName", from: "A", to: "B" }],
        completedAt: null,
        lastActivityAt: new Date(),
      },
      { id: "audit-1" }
    )
    const result = await completeEditSession(tx as never, {
      surveyId: "s1",
      operationId: "op-1",
      user,
      surveyStatus: "IN_PROGRESS",
    })
    expect(result).toEqual({ written: false, auditId: "audit-1" })
    expect(tx.$executeRawUnsafe).not.toHaveBeenCalled()
  })

  it("completes an empty session without writing SURVEY_UPDATED", async () => {
    const tx = makeTx({
      id: "sess-1",
      surveyId: "s1",
      actorId: "u1",
      operationId: "op-1",
      source: "WEB",
      changedFields: [],
      completedAt: null,
      lastActivityAt: new Date(),
    })
    const result = await completeEditSession(tx as never, {
      surveyId: "s1",
      operationId: "op-1",
      user,
      surveyStatus: "DRAFT",
    })
    expect(result.written).toBe(false)
    expect(tx.$executeRawUnsafe).not.toHaveBeenCalled()
  })
})
