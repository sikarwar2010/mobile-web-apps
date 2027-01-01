/**
 * Dual-map: Prisma enum names ↔ Configuration Registry category codes.
 * Surveys still store enum string codes during the migration window.
 */
export const ENUM_TO_CATEGORY: Record<string, string> = {
  AssessmentYear: "ASSESSMENT_YEAR",
  OwnershipType: "OWNERSHIP_TYPE",
  PropertyUse: "PROPERTY_USE",
  PropertyType: "PROPERTY_TYPE",
  RoadType: "ROAD_TYPE",
  TaxRateZone: "TAX_RATE_ZONE",
  ConstructionType: "CONSTRUCTION_TYPE",
  Situation: "SITUATION",
  UsageFactor: "USAGE_FACTOR",
  UsageType: "USAGE_TYPE",
}

/** Catalogs the mobile survey form reads. The API returns them together so opening a form costs one request. */
export const FORM_CATALOG_CODES = [
  "OWNERSHIP_TYPE",
  "PROPERTY_USE",
  "PROPERTY_TYPE",
  "SITUATION",
  "ROAD_TYPE",
  "TAX_RATE_ZONE",
  "USAGE_FACTOR",
  "USAGE_TYPE",
  "CONSTRUCTION_TYPE",
] as const
export type FormCatalogCode = (typeof FORM_CATALOG_CODES)[number]

export function enumCodeToCatalogCode(enumName: string, code: string): { categoryCode: string; entryCode: string } {
  const categoryCode = ENUM_TO_CATEGORY[enumName]
  if (!categoryCode) {
    throw new Error(`Unknown enum catalog mapping: ${enumName}`)
  }
  return { categoryCode, entryCode: code }
}
