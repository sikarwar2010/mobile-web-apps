import { DashboardRepository } from "./dashboard.repository.js"

function cell(
  wardId: string,
  surveyStatus: string,
  qcStatus: string,
  count: number,
  readings: number,
  metres: number | null
) {
  return {
    districtId: "district-1",
    ulbId: "ulb-1",
    wardId,
    surveyStatus,
    qcStatus,
    _count: { _all: count, gpsAccuracyMeters: readings },
    _sum: { gpsAccuracyMeters: metres === null ? null : { toNumber: () => metres } },
  }
}

describe("DashboardRepository", () => {
  const month = new Date().toISOString().slice(0, 7)
  const prisma = {
    db: {
      $queryRaw: () => Promise.resolve([{ period: month, count: 25_000 }]),
      survey: {
        count: () => Promise.resolve(12),
        groupBy: (args: { by: string[] }) =>
          Promise.resolve(
            args.by.includes("surveyStatus")
              ? [
                  cell("ward-1", "DRAFT", "PENDING", 2, 1, 4),
                  cell("ward-1", "SUBMITTED", "PENDING", 3, 2, 12),
                  cell("ward-1", "SUBMITTED", "APPROVED", 5, 0, null),
                  cell("ward-2", "APPROVED", "APPROVED", 2, 1, 10),
                ]
              : []
          ),
        findMany: () => Promise.resolve([]),
      },
      user: { findMany: () => Promise.resolve([]) },
      ward: { findMany: () => Promise.resolve([]) },
      district: { findMany: () => Promise.resolve([]) },
      ulb: { findMany: () => Promise.resolve([]) },
      importJob: {
        findMany: () => Promise.resolve([{ id: "import-1", status: "PROCESSING", originalName: "batch.xlsx" }]),
      },
      exportJob: {
        findMany: () =>
          Promise.resolve([{ id: "export-1", status: "QUEUED", reportType: "survey-data", format: "XLSX" }]),
      },
    },
  }

  const repo = new DashboardRepository(prisma as never)
  const user = {
    id: "user-1",
    tenantRoles: [
      {
        id: "role-1",
        roleId: "role",
        roleName: "ADMIN",
        permissions: ["dashboard:view"],
        stateId: null,
        districtId: null,
        ulbId: null,
        wardId: null,
        isActive: true,
      },
    ],
  } as never

  it("returns QC, GPS, and current-user job signals alongside survey totals", async () => {
    const summary = await repo.getSummary(user)

    expect(summary.qcStatus).toEqual({ PENDING: 5, APPROVED: 7 })
    expect(summary.buckets).toEqual({
      fieldDraft: 2,
      pendingQc: 3,
      approved: 7,
      returned: 0,
      rework: 0,
      total: 12,
    })
    expect(summary.pendingApproval).toBe(3)
    expect(summary.total).toBe(12)
    expect(summary.byStatus).toEqual({ DRAFT: 2, SUBMITTED: 8, APPROVED: 2 })
    expect(summary.byUlb).toEqual([{ id: "ulb-1", name: "Unknown ULB", count: 12 }])
    expect(summary.byWard).toEqual([
      { id: "ward-1", name: "Unknown ward", count: 10, byStatus: { DRAFT: 2, SUBMITTED: 8 } },
      { id: "ward-2", name: "Unknown ward", count: 2, byStatus: { APPROVED: 2 } },
    ])
    expect(summary.gps).toEqual({ averageAccuracyMeters: 6.5 })
    expect(summary.jobs.imports).toEqual([{ id: "import-1", status: "PROCESSING", originalName: "batch.xlsx" }])
    expect(summary.jobs.exports).toEqual([
      { id: "export-1", status: "QUEUED", reportType: "survey-data", format: "XLSX" },
    ])
  })

  it("counts a month with more surveys than the old 10,000 row limit in full", async () => {
    const summary = await repo.getSummary(user)
    expect(summary.monthlyTrend).toHaveLength(12)
    expect(summary.monthlyTrend.at(-1)?.count).toBe(25_000)
  })
})
