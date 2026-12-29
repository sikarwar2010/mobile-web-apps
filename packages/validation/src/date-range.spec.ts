import { describe, expect, it } from "@jest/globals"
import { reportDateRange } from "./date-range.js"

describe("reportDateRange", () => {
  it("covers the whole last day when only a date is given", () => {
    expect(reportDateRange("2026-01-01", "2026-01-31")).toEqual({
      gte: new Date("2026-01-01T00:00:00.000Z"),
      lte: new Date("2026-01-31T23:59:59.999Z"),
    })
  })

  it("keeps an explicit time and an open end", () => {
    expect(reportDateRange(undefined, "2026-01-31T10:00:00.000Z")).toEqual({
      lte: new Date("2026-01-31T10:00:00.000Z"),
    })
    expect(reportDateRange()).toBeUndefined()
  })
})
