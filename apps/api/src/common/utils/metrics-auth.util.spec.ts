import { describe, expect, it } from "@jest/globals"
import { UnauthorizedException } from "@nestjs/common"
import { assertMetricsBearer } from "./metrics-auth.util.js"

describe("assertMetricsBearer", () => {
  it("fails closed when the token is unset or the header is wrong", () => {
    expect(() => assertMetricsBearer("Bearer secret", undefined)).toThrow(UnauthorizedException)
    expect(() => assertMetricsBearer(undefined, "secret")).toThrow(UnauthorizedException)
    expect(() => assertMetricsBearer("Bearer other", "secret")).toThrow(UnauthorizedException)
  })

  it("accepts the configured bearer token", () => {
    expect(() => assertMetricsBearer("Bearer secret", "secret")).not.toThrow()
  })
})
