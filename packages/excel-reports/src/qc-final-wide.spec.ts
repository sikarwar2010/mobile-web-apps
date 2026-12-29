import { afterAll, beforeAll, describe, expect, it } from "@jest/globals"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { streamQcFinalWideWorkbookToFile, type QcFinalRowSource } from "./qc-final-wide.js"

function row(propertyId: string): QcFinalRowSource {
  return {
    id: propertyId,
    propertyId,
    assessmentYear: "AY_2026_27",
    surveyStatus: "APPROVED",
    qcStatus: "APPROVED",
    createdAt: new Date("2026-08-01T00:00:00.000Z"),
    coOwners: [],
    floors: [],
    photos: [],
  }
}

describe("QC Final duplicate detection", () => {
  let dir = ""
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "qc-dup-"))
  })
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it("compares Property Ids, not the Status column", async () => {
    const result = await streamQcFinalWideWorkbookToFile(join(dir, "unique.xlsx"), [
      row("801262-001-00001-001-R"),
      row("801262-001-00002-001-R"),
    ])
    expect(result).toEqual({ rowCount: 2, duplicateSurveyIds: [] })
  })

  it("reports a Property Id that appears twice", async () => {
    const result = await streamQcFinalWideWorkbookToFile(join(dir, "duplicate.xlsx"), [
      row("801262-001-00001-001-R"),
      row("801262-001-00001-001-R"),
    ])
    expect(result.duplicateSurveyIds).toEqual(["801262-001-00001-001-R"])
  })
})
