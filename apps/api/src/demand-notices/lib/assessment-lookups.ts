import type { PrismaService } from "../../prisma/prisma.service.js"

type Db = PrismaService["db"]

/**
 * Catalog and rate reads for one request. Every notice of a ward shares the same assessment year, zone,
 * construction and tax-config rows, so each is read once instead of once per survey and floor.
 */
export class AssessmentLookups {
  private readonly entries = new Map<string, ReturnType<AssessmentLookups["readEntry"]>>()
  private readonly configs = new Map<string, ReturnType<AssessmentLookups["readTaxConfig"]>>()

  constructor(private readonly db: Db) {}

  activeEntry(category: "ASSESSMENT_YEAR" | "TAX_RATE_ZONE" | "CONSTRUCTION_TYPE", code: string) {
    const key = `${category}:${code}`
    const cached = this.entries.get(key) ?? this.readEntry(category, code)
    this.entries.set(key, cached)
    return cached
  }

  taxConfig(wardId: string, assessmentYearId: string) {
    const key = `${wardId}:${assessmentYearId}`
    const cached = this.configs.get(key) ?? this.readTaxConfig(wardId, assessmentYearId)
    this.configs.set(key, cached)
    return cached
  }

  private readEntry(category: string, code: string) {
    return this.db.referenceEntry.findFirst({ where: { code, status: "ACTIVE", category: { code: category } } })
  }

  private readTaxConfig(wardId: string, assessmentYearId: string) {
    return this.db.taxConfig.findUnique({
      where: { wardId_assessmentYearId: { wardId, assessmentYearId } },
      include: { cells: { include: { roadWidthEntry: true, constructionEntry: true } } },
    })
  }
}
