import { beforeEach, describe, expect, it, jest } from "@jest/globals"
import type { AuthenticatedUser } from "../common/interfaces/authenticated-user.interface.js"
import { QcRepository } from "./qc.repository.js"

function getSearchOr(findMany: jest.Mock): Array<Record<string, unknown>> {
  const call = findMany.mock.calls[0]?.[0] as {
    where: { AND: Array<{ OR?: unknown[] }> }
  }
  const base = call.where.AND[0]
  return (base?.OR ?? []) as Array<Record<string, unknown>>
}

const STATUS_ROWS = [
  { surveyStatus: "DRAFT", qcStatus: "PENDING", _count: { _all: 1 } },
  { surveyStatus: "REOPENED", qcStatus: "PENDING", _count: { _all: 2 } },
  { surveyStatus: "SUBMITTED", qcStatus: "PENDING", _count: { _all: 4 } },
  { surveyStatus: "SUBMITTED", qcStatus: "APPROVED", _count: { _all: 8 } },
  { surveyStatus: "SUBMITTED", qcStatus: "REJECTED", _count: { _all: 16 } },
  { surveyStatus: "APPROVED", qcStatus: "APPROVED", _count: { _all: 32 } },
  { surveyStatus: "REJECTED", qcStatus: "PENDING", _count: { _all: 64 } },
]

describe("QcRepository listRegistry search", () => {
  const user: AuthenticatedUser = {
    id: "u1",
    clerkUserId: "c1",
    email: "qc@test.com",
    fullName: "QC",
    phone: null,
    isActive: true,
    permissions: ["survey:approve"],
    tenantRoles: [
      {
        id: "tr1",
        roleId: "r1",
        roleName: "QC_SUPERVISOR",
        permissions: ["survey:approve"],
        stateId: null,
        districtId: null,
        ulbId: null,
        wardId: null,
        isActive: true,
      },
    ],
  }

  let findMany: jest.Mock
  let count: jest.Mock
  let coOwners: jest.Mock
  let repo: QcRepository

  beforeEach(() => {
    findMany = jest.fn()
    count = jest.fn()
    coOwners = jest.fn(() => Promise.resolve([{ surveyId: "co-owned-survey" }]))
    const prisma = {
      db: {
        coOwner: { findMany: coOwners },
        survey: { findMany, count, groupBy: () => Promise.resolve(STATUS_ROWS) },
        district: { findUnique: jest.fn() },
        ulb: { findUnique: jest.fn() },
        ward: { findUnique: jest.fn() },
      },
    }
    const wardCatalog = { listScopedWards: jest.fn<() => Promise<unknown[]>>(() => Promise.resolve([])) }
    const surveysService = {
      ensureFormulaPropertyId: jest.fn(<T>(survey: T) => Promise.resolve(survey)),
    }
    repo = new QcRepository(prisma as never, wardCatalog as never, surveysService as never)
  })

  it("all / omitted searchField uses propertyId, owner, and parcel only (no ward/surveyor)", async () => {
    findMany.mockResolvedValue([] as never)
    count.mockResolvedValue(0 as never)

    await repo.listRegistry(user, { search: "00001", page: 1, limit: 50 })

    const or = getSearchOr(findMany)
    expect(or).toEqual(
      expect.arrayContaining([
        { propertyId: { contains: "00001", mode: "insensitive" } },
        { respondentName: { contains: "00001", mode: "insensitive" } },
        { id: { in: ["co-owned-survey"] } },
        { parcelNumber: { contains: "00001", mode: "insensitive" } },
        {
          parcelNumber: {
            in: expect.arrayContaining(["1", "01", "001", "0001", "00001"]),
          },
        },
      ])
    )
    expect(or.some(c => "wardNumber" in c)).toBe(false)
    expect(or.some(c => "assignedTo" in c)).toBe(false)
    expect(or.some(c => "createdBy" in c)).toBe(false)
  })

  it("searchField=owner matches respondentName and coOwners only", async () => {
    findMany.mockResolvedValue([] as never)
    count.mockResolvedValue(0 as never)

    await repo.listRegistry(user, { search: "Ram", searchField: "owner", page: 1, limit: 50 })

    const or = getSearchOr(findMany)
    expect(or).toEqual([
      { id: { in: ["co-owned-survey"] } },
      {
        AND: [
          { respondentName: { contains: "Ram", mode: "insensitive" } },
          {
            OR: [
              { relationshipWithOwner: { equals: "Self", mode: "insensitive" } },
              { relationshipWithOwner: { equals: "Owner", mode: "insensitive" } },
            ],
          },
        ],
      },
    ])
  })

  it("searchField=parcel matches parcel contains and variants", async () => {
    findMany.mockResolvedValue([] as never)
    count.mockResolvedValue(0 as never)

    await repo.listRegistry(user, { search: "00001", searchField: "parcel", page: 1, limit: 50 })

    const or = getSearchOr(findMany)
    expect(or).toEqual(
      expect.arrayContaining([
        { parcelNumber: { contains: "00001", mode: "insensitive" } },
        {
          parcelNumber: {
            in: expect.arrayContaining(["1", "01", "001", "0001", "00001"]),
          },
        },
      ])
    )
    expect(or.some(c => "propertyId" in c)).toBe(false)
    expect(or.some(c => "respondentName" in c)).toBe(false)
  })

  it("searchField=propertyId matches propertyId only", async () => {
    findMany.mockResolvedValue([] as never)
    count.mockResolvedValue(0 as never)

    await repo.listRegistry(user, {
      search: "801262",
      searchField: "propertyId",
      page: 1,
      limit: 50,
    })

    expect(getSearchOr(findMany)).toEqual([{ propertyId: { contains: "801262", mode: "insensitive" } }])
  })

  it("maps ownerName from primary co-owner, not respondentName", async () => {
    findMany.mockResolvedValue([
      {
        id: "s1",
        propertyId: "801262-008-00001-001-M",
        surveyStatus: "SUBMITTED",
        qcStatus: "PENDING",
        parcelNumber: "00001",
        wardNumber: "08",
        propertyUse: "MIX_PROPERTY",
        respondentName: "Kishan",
        mobileNumber: "8273955117",
        submittedAt: new Date("2026-01-01"),
        approvedAt: null,
        createdAt: new Date("2026-01-01"),
        assignedTo: { id: "u2", fullName: "Surveyor" },
        createdBy: { id: "u1", fullName: "QC" },
        ward: { id: "w1", wardName: "Ward 08", wardNumber: "08" },
        ulb: { id: "ulb1", name: "Etah", code: "801262" },
        district: { id: "d1", name: "Etah" },
        coOwners: [{ name: "Ramjeet Shaky" }],
      },
    ] as never)
    count.mockResolvedValue(1 as never)

    const result = await repo.listRegistry(user, { search: "00001", page: 1, limit: 50, status: "all" })

    expect(result.items[0]?.ownerName).toBe("Ramjeet Shaky")
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          coOwners: { select: { name: true, ownerIndex: true }, orderBy: { ownerIndex: "asc" } },
          ulb: { select: { id: true, name: true, code: true } },
        }),
      })
    )
  })

  it("displays canonical Property ID for malformed stored values via formula fields", async () => {
    const ensureFormulaPropertyId = jest.fn(<T>(survey: T) => Promise.resolve(survey))
    const surveysService = { ensureFormulaPropertyId }
    repo = new QcRepository(
      {
        db: {
          survey: { findMany, count, groupBy: () => Promise.resolve(STATUS_ROWS) },
          district: { findUnique: jest.fn() },
          ulb: { findUnique: jest.fn() },
          ward: { findUnique: jest.fn() },
        },
      } as never,
      { listScopedWards: jest.fn<() => Promise<unknown[]>>(() => Promise.resolve([])) } as never,
      surveysService as never
    )

    findMany.mockResolvedValue([
      {
        id: "s1",
        propertyId: "801262-017-00015-001-R__R18DY5XT",
        ulbCode: "801262",
        unitSubNo: "1",
        surveyStatus: "SUBMITTED",
        qcStatus: "PENDING",
        parcelNumber: "15",
        wardNumber: "17",
        propertyUse: "RESIDENTIAL",
        respondentName: "Owner",
        mobileNumber: null,
        submittedAt: null,
        approvedAt: null,
        createdAt: new Date("2026-01-01"),
        assignedTo: null,
        createdBy: { id: "u1", fullName: "QC" },
        ward: { id: "w1", wardName: "Ward 17", wardNumber: "17" },
        ulb: { id: "ulb1", name: "ULB", code: "801262" },
        district: { id: "d1", name: "District" },
        coOwners: [],
      },
    ] as never)
    count.mockResolvedValue(1 as never)

    const result = await repo.listRegistry(user, { page: 1, limit: 50, status: "all" })

    expect(ensureFormulaPropertyId).toHaveBeenCalled()
    expect(result.items[0]?.propertyId).toBe("801262-017-00015-001-R")
  })

  it("falls back to respondentName when no co-owners", async () => {
    findMany.mockResolvedValue([
      {
        id: "s1",
        propertyId: "801262-008-00001-001-M",
        surveyStatus: "SUBMITTED",
        qcStatus: "PENDING",
        parcelNumber: "00001",
        wardNumber: "08",
        propertyUse: "RESIDENTIAL",
        respondentName: "Kishan",
        mobileNumber: null,
        submittedAt: null,
        approvedAt: null,
        createdAt: new Date("2026-01-01"),
        assignedTo: null,
        createdBy: { id: "u1", fullName: "QC" },
        ward: null,
        ulb: null,
        district: null,
        coOwners: [],
      },
    ] as never)
    count.mockResolvedValue(1 as never)

    const result = await repo.listRegistry(user, { page: 1, limit: 50, status: "all" })
    expect(result.items[0]?.ownerName).toBe("Not recorded")
  })

  it("empty search does not add OR text filter", async () => {
    findMany.mockResolvedValue([] as never)
    count.mockResolvedValue(0 as never)

    const result = await repo.listRegistry(user, { page: 1, limit: 50, status: "all" })

    expect(getSearchOr(findMany)).toEqual([])
    // Only the page total is counted separately. Every tab figure comes from one grouped query.
    expect(count).toHaveBeenCalledTimes(1)
    expect(result.counts).toEqual({
      pendingApproved: 44,
      pendingQc: 4,
      approved: 40,
      returned: 82,
      parcelShared: 0,
      all: 127,
    })
  })

  it("mixed-case search still uses insensitive contains", async () => {
    findMany.mockResolvedValue([] as never)
    count.mockResolvedValue(0 as never)

    await repo.listRegistry(user, { search: "RaM", searchField: "owner", page: 1, limit: 50 })

    expect(getSearchOr(findMany)).toEqual([
      { id: { in: ["co-owned-survey"] } },
      {
        AND: [
          { respondentName: { contains: "RaM", mode: "insensitive" } },
          {
            OR: [
              { relationshipWithOwner: { equals: "Self", mode: "insensitive" } },
              { relationshipWithOwner: { equals: "Owner", mode: "insensitive" } },
            ],
          },
        ],
      },
    ])
  })

  it("skips tab counts when search is set (only page total count)", async () => {
    findMany.mockResolvedValue([] as never)
    count.mockResolvedValue(0 as never)

    const result = await repo.listRegistry(user, { search: "Ram", page: 1, limit: 50, status: "all" })

    expect(result.counts).toBeNull()
    // Only the page-total count — not 5 tab counts
    expect(count).toHaveBeenCalledTimes(1)
  })
})
