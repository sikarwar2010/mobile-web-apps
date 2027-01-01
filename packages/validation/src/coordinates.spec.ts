import { describe, expect, it } from "@jest/globals"
import { isMapCoordinate } from "./coordinates.js"

describe("isMapCoordinate", () => {
  it("accepts survey points and the limits", () => {
    expect(isMapCoordinate(28.8386481, 78.7733286)).toBe(true)
    expect(isMapCoordinate(-90, 180)).toBe(true)
    expect(isMapCoordinate(0, 78.7)).toBe(true)
  })

  it("rejects missing, swapped, out-of-range and empty points", () => {
    expect(isMapCoordinate(null, 78.7)).toBe(false)
    expect(isMapCoordinate(28.8, undefined)).toBe(false)
    expect(isMapCoordinate("28.8", "78.7")).toBe(false)
    expect(isMapCoordinate(Number.NaN, 78.7)).toBe(false)
    expect(isMapCoordinate(90.1, 78.7)).toBe(false)
    expect(isMapCoordinate(28.8, -180.1)).toBe(false)
    expect(isMapCoordinate(0, 0)).toBe(false)
  })
})
