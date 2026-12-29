import { describe, expect, it } from "@jest/globals"
import { toCsvCell, toCsvDocument } from "./csv.js"

describe("CSV export", () => {
  it("neutralises text that a spreadsheet would evaluate as a formula", () => {
    expect(toCsvCell('=HYPERLINK("http://evil.example","x")')).toBe(`"'=HYPERLINK(""http://evil.example"",""x"")"`)
    expect(toCsvCell("+cmd|' /C calc'!A0")).toBe(`"'+cmd|' /C calc'!A0"`)
    expect(toCsvCell("@SUM(A1)")).toBe(`"'@SUM(A1)"`)
    expect(toCsvCell("-2+3+cmd")).toBe(`"'-2+3+cmd"`)
  })

  it("keeps phone numbers, signed numbers, names and Unicode unchanged", () => {
    expect(toCsvCell("+91 98765 43210")).toBe('"+91 98765 43210"')
    expect(toCsvCell("-12.5")).toBe('"-12.5"')
    expect(toCsvCell(-12.5)).toBe('"-12.5"')
    expect(toCsvCell("रमेश कुमार")).toBe('"रमेश कुमार"')
  })

  it("writes dates and Prisma decimals without embedded quotes", () => {
    expect(toCsvCell(new Date("2026-08-01T00:00:00.000Z"))).toBe('"2026-08-01T00:00:00.000Z"')
    expect(toCsvCell({ toFixed: () => "1250.5" })).toBe('"1250.5"')
    expect(toCsvCell(null)).toBe('""')
  })

  it("escapes quotes, commas and line breaks inside a cell", () => {
    expect(toCsvDocument(["id", "name"], [{ id: "1", name: 'A "B", C\nD' }])).toBe('id,name\n"1","A ""B"", C\nD"')
  })
})
