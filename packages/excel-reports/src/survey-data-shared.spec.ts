import { describe, expect, it } from "@jest/globals"
import { buildExportFilename, sanitizeExportPathSegment, wardSurveyDataZipEntry } from "./survey-data-shared.js"

describe("sanitizeExportPathSegment", () => {
  it("replaces every C0 control character and every reserved path character", () => {
    for (let code = 0; code <= 0x1f; code += 1) {
      expect(sanitizeExportPathSegment(`a${String.fromCharCode(code)}b`)).toBe("a-b")
    }
    for (const reserved of '<>:"/\\|?*') {
      expect(sanitizeExportPathSegment(`a${reserved}b`)).toBe("a-b")
    }
  })

  it("leaves DEL, C1 characters and Unicode names unchanged", () => {
    expect(sanitizeExportPathSegment("a\u007fb")).toBe("a\u007fb")
    expect(sanitizeExportPathSegment("a\u0080b")).toBe("a\u0080b")
    expect(sanitizeExportPathSegment("वार्ड 1")).toBe("वार्ड-1")
    expect(sanitizeExportPathSegment("Ward 😀")).toBe("Ward-😀")
  })

  it("collapses separators, trims them and falls back to unknown", () => {
    expect(sanitizeExportPathSegment("  ../../etc/passwd\u0000 ")).toBe("..-..-etc-passwd")
    expect(sanitizeExportPathSegment("\u0001\u0002")).toBe("unknown")
    expect(sanitizeExportPathSegment("")).toBe("unknown")
    expect(sanitizeExportPathSegment("x".repeat(200))).toHaveLength(80)
  })

  it("builds file names and zip entries from sanitised parts", () => {
    expect(buildExportFilename({ report: "qc_final", wardName: "Ward 1/A", districtName: "Etah" })).toBe(
      "QC_Final_Report_Ward-1-A_Etah.xlsx"
    )
    expect(wardSurveyDataZipEntry("801262", "1", "Ward\n1")).toBe("801262/1-Ward-1.xlsx")
  })
})
