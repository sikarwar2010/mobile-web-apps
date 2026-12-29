import type { SurveyRegistryRecord } from "@/lib/api/types"
import { downloadXlsx } from "@/lib/xlsx-download"

const EXPORT_HEADERS = [
  "S.No",
  "Status",
  "Surveyor Name",
  "Property ID",
  "Ward Number",
  "Sector Number",
  "Parcel Number",
  "Owner Name",
  "Survey Date",
] as const

export async function exportRegistryToExcel(rows: SurveyRegistryRecord[], filename = "Survey_Registry.xlsx") {
  await downloadXlsx(
    "Survey Registry",
    EXPORT_HEADERS,
    rows.map((row, index) => [
      index + 1,
      row.status,
      row.surveyorName,
      row.propertyId,
      row.wardNumber,
      row.sectorNo,
      row.parcelNumber,
      row.ownerName,
      row.surveyDate,
    ]),
    filename
  )
}
