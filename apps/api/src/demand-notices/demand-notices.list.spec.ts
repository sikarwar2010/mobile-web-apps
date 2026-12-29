import { describe, expect, it, jest } from "@jest/globals"
import { DemandNoticesService } from "./demand-notices.service.js"

/** 25 approved surveys of one ward, two floors each, priced from the same published rate table. */
describe("DemandNoticesService.list", () => {
  const survey = (index: number) => ({
    id: `s${index}`,
    propertyId: `P${index}`,
    wardId: "ward-1",
    assessmentYear: "AY_2026_2027",
    taxRateZone: "ZONE_A",
    propertyUse: "RESIDENTIAL",
    waterConnection: "YES",
    approvedAt: new Date("2026-10-01T00:00:00.000Z"),
    coOwners: [],
    photos: [],
    floors: ["GROUND_FLOOR", "FIRST_FLOOR"].map(floorPosition => ({
      floorPosition,
      constructionType: "RCC",
      usageFactor: "RESIDENTIAL",
      usageType: "SELF_OCCUPIED",
      areaSqFt: 100 * index,
    })),
    ward: { id: "ward-1", wardName: "Ward 1", wardNumber: "1" },
    ulb: { id: "ulb-1", name: "Etah", type: "MUNICIPAL_COUNCIL", district: null },
    district: { id: "d1", name: "Etah" },
    state: { id: "s1", name: "Uttar Pradesh" },
  })

  it("reads shared catalog and rate rows once per page, not once per survey and floor", async () => {
    const referenceEntry = {
      findFirst: jest.fn(({ where }: { where: { code: string } }) => Promise.resolve({ id: `ref-${where.code}` })),
    }
    const taxConfig = {
      findUnique: jest.fn(() =>
        Promise.resolve({
          status: "PUBLISHED",
          assessablePct: 80,
          propertyTaxPct: 10,
          waterTaxPct: 7.5,
          drainageTaxPct: 2.5,
          penaltyPct: 0,
          cells: [{ roadWidthEntryId: "ref-ZONE_A", constructionEntryId: "ref-RCC", annualRatePerSqFt: 12 }],
        })
      ),
    }
    const surveys = Array.from({ length: 25 }, (_, index) => survey(index + 1))
    const db = {
      referenceEntry,
      taxConfig,
      survey: { count: () => Promise.resolve(25), findMany: () => Promise.resolve(surveys) },
    }
    const service = new DemandNoticesService({ db } as never, {} as never, {} as never)

    const page = await service.list({ page: 1, limit: 25 }, {
      tenantRoles: [{ isActive: true, stateId: null, districtId: null, ulbId: null, wardId: null }],
    } as never)

    expect(page.items).toHaveLength(25)
    expect(page.kpis.rateMissingCount).toBe(0)
    // Demand still scales with each survey's own area.
    expect(page.items[1]!.totalDemand).toBeCloseTo(page.items[0]!.totalDemand! * 2, 1)
    expect(referenceEntry.findFirst).toHaveBeenCalledTimes(3)
    expect(taxConfig.findUnique).toHaveBeenCalledTimes(1)
  })
})
