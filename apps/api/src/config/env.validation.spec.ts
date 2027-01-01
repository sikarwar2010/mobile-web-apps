import "reflect-metadata"
import { describe, expect, it } from "@jest/globals"
import { validateEnv } from "./env.validation.js"

function productionBase(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    NODE_ENV: "production",
    PORT: 4000,
    DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/survey?schema=public",
    CORS_ORIGIN: "https://survey.ringerlabs.com",
    STORAGE_PROVIDER: "s3",
    AWS_REGION: "ap-south-1",
    AWS_S3_BUCKET: "ci-bucket",
    REDIS_URL: "redis://:ci-redis-password@redis:6379",
    CLERK_SECRET_KEY: "sk_live_ci",
    CLERK_PUBLISHABLE_KEY: "pk_live_ci",
    CLERK_AUTHORIZED_PARTIES: "https://survey.ringerlabs.com",
    PHOTO_ACCESS_TOKEN_SECRET: "ci-photo-access-secret",
    METRICS_BEARER_TOKEN: "ci-metrics-token",
    ...overrides,
  }
}

describe("validateEnv production Clerk requirements", () => {
  it("accepts a complete production config with CLERK_PUBLISHABLE_KEY", () => {
    const validated = validateEnv(productionBase())
    expect(validated.CLERK_PUBLISHABLE_KEY).toBe("pk_live_ci")
  })

  it.each(["CLERK_SECRET_KEY", "CLERK_PUBLISHABLE_KEY", "PORTAL_CLERK_SECRET_KEY"])(
    "rejects a Clerk development key in %s without printing it",
    name => {
      const key = `${name === "CLERK_PUBLISHABLE_KEY" ? "pk" : "sk"}_test_value123`
      let message = ""
      try {
        validateEnv(productionBase({ [name]: key }))
      } catch (error) {
        message = (error as Error).message
      }
      expect(message).toContain(`${name} is a Clerk development key`)
      expect(message).not.toContain("value123")
    }
  )

  it("rejects production when CLERK_PUBLISHABLE_KEY is missing", () => {
    expect(() => validateEnv(productionBase({ CLERK_PUBLISHABLE_KEY: undefined }))).toThrow(
      /CLERK_PUBLISHABLE_KEY is required when production/
    )
  })

  it("rejects production when CLERK_PUBLISHABLE_KEY is empty", () => {
    expect(() => validateEnv(productionBase({ CLERK_PUBLISHABLE_KEY: "" }))).toThrow(
      /CLERK_PUBLISHABLE_KEY is required when production/
    )
  })

  it("does not treat NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY as a production substitute", () => {
    expect(() =>
      validateEnv(
        productionBase({
          CLERK_PUBLISHABLE_KEY: undefined,
          NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_live_ci",
        })
      )
    ).toThrow(/CLERK_PUBLISHABLE_KEY is required when production/)
  })

  it("still requires CLERK_SECRET_KEY in production", () => {
    expect(() => validateEnv(productionBase({ CLERK_SECRET_KEY: "" }))).toThrow(
      /CLERK_SECRET_KEY is required when production/
    )
  })

  it("reports every missing production Clerk variable in one error", () => {
    expect(() =>
      validateEnv(
        productionBase({
          CLERK_SECRET_KEY: undefined,
          CLERK_PUBLISHABLE_KEY: "",
          CLERK_AUTHORIZED_PARTIES: undefined,
        })
      )
    ).toThrow(
      /CLERK_SECRET_KEY is required when production.*CLERK_PUBLISHABLE_KEY is required when production.*CLERK_AUTHORIZED_PARTIES is required when production/
    )
  })

  it("accepts production config without CLERK_WEBHOOK_SIGNING_SECRET", () => {
    const validated = validateEnv(productionBase({ CLERK_WEBHOOK_SIGNING_SECRET: undefined }))
    expect(validated.CLERK_WEBHOOK_SIGNING_SECRET).toBeUndefined()
  })
})
