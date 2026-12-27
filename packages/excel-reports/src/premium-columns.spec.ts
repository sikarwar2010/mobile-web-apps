import { describe, expect, it } from "@jest/globals"
import {
  COMMON_SURVEY_COLUMNS,
  QC_FINAL_COLUMNS,
  SURVEY_ID_COLUMN_INDEX,
  toCommonSurveyRow,
  toQcFinalRow,
} from "./premium-columns.js"
import type { SurveyExportBundle } from "./types.js"

const survey: SurveyExportBundle = {
  id: "survey-1",
  propertyId: "801262-001-00004-001-R",
  assessmentYear: "AY_2026_27",
  surveyStatus: "APPROVED",
  qcStatus: "APPROVED",
  parcelNumber: "4",
  unitSubNo: "1",
  sectorNo: "07",
  respondentName: "रमेश कुमार",
  createdAt: new Date("2026-08-01T00:00:00.000Z"),
  ward: { wardNumber: "1", wardName: "Ward 1 - Etah" },
  ulb: { name: "Etah", code: "801262" },
  district: { name: "Etah" },
  coOwners: [{ name: "रमेश कुमार", fatherOrHusbandName: "सुरेश", mobile: "9876543210" }],
  floors: [
    {
      floorPosition: "GROUND_FLOOR",
      usageFactor: "RESIDENTIAL",
      usageType: "SELF_OCCUPIED",
      constructionType: "RCC",
      areaSqFt: 500,
    },
    {
      floorPosition: "FIFTH_FLOOR_PLUS",
      usageFactor: "COMMERCIAL",
      usageType: "RENTED",
      constructionType: "RCC",
      areaSqFt: 120,
    },
  ],
  photos: [],
}

const headers = (columns: ReadonlyArray<{ header: string }>) => columns.map((column) => column.header)

describe("premium survey columns", () => {
  it("writes one value per header for Survey Data and QC Final", () => {
    expect(toCommonSurveyRow(survey, 1)).toHaveLength(COMMON_SURVEY_COLUMNS.length)
    expect(toQcFinalRow(survey, 1, null)).toHaveLength(QC_FINAL_COLUMNS.length)
  })

  it("reports floors in the single Floors column and never as a per-floor pivot", () => {
    const all = headers(QC_FINAL_COLUMNS)
    expect(all.filter((header) => header === "Floors")).toHaveLength(1)
    expect(all.some((header) => /^(Basement|Ground Floor|Open Land) (Area|Usage|Construction)/.test(header))).toBe(false)

    const floors = String(toCommonSurveyRow(survey, 1)[all.indexOf("Floors")])
    expect(floors).toContain("500")
    expect(floors).toContain("120")
  })

  it("keeps the Property Id at the documented column with leading zeros", () => {
    const row = toCommonSurveyRow(survey, 1)
    expect(headers(COMMON_SURVEY_COLUMNS)[SURVEY_ID_COLUMN_INDEX - 1]).toBe("Property Id")
    expect(row[SURVEY_ID_COLUMN_INDEX - 1]).toBe("801262-001-00004-001-R")
  })

  it("preserves Unicode owner names", () => {
    const row = toCommonSurveyRow(survey, 1)
    expect(row[headers(COMMON_SURVEY_COLUMNS).indexOf("Owner Name")]).toBe("रमेश कुमार")
  })
})
