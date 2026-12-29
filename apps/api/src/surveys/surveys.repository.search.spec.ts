import { describe, expect, it, jest } from "@jest/globals"
import { SurveysRepository } from "./surveys.repository.js"

describe("SurveysRepository search", () => {
  it("matches co-owner names and the parcel number as well as the survey's own fields", async () => {
    const findMany = jest.fn().mockResolvedValue([] as never)
    const repository = new SurveysRepository({ db: { survey: { findMany } } } as never)
    const admin = {
      userId: "u1",
      permissions: ["survey:view"],
      tenantRoles: [{ id: "tr1", roleName: "ADMIN", isActive: true, stateId: null, districtId: null, ulbId: null }],
    }

    await repository.findAll({ cursorPagination: "true", search: "Sharma" }, admin as never)

    const contains = { contains: "Sharma", mode: "insensitive" }
    const { where } = findMany.mock.calls[0]![0] as { where: unknown }
    const text = JSON.stringify(where)
    for (const field of ["propertyId", "respondentName", "mobileNumber", "houseDoorNo", "parcelNumber"]) {
      expect(text).toContain(JSON.stringify({ [field]: contains }))
    }
    expect(text).toContain(JSON.stringify({ coOwners: { some: { name: contains } } }))
  })
})
