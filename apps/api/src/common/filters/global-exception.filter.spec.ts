import { beforeEach, describe, expect, it, jest } from "@jest/globals"
import { HttpStatus, Logger } from "@nestjs/common"
import { GlobalExceptionFilter } from "./global-exception.filter.js"

describe("GlobalExceptionFilter unique vs prisma dump", () => {
  const filter = new GlobalExceptionFilter()
  let statusCode = 0
  let body: { message?: string; statusCode?: number } = {}

  const headers: Record<string, string> = {}
  const response = {
    setHeader: (name: string, value: string) => {
      headers[name] = value
    },
    status: (code: number) => {
      statusCode = code
      return {
        json: (payload: { message?: string; statusCode?: number }) => {
          body = payload
        },
      }
    },
  }

  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => ({ method: "POST", url: "/wards" }),
    }),
  }

  beforeEach(() => {
    statusCode = 0
    body = {}
    jest.spyOn(console, "error").mockImplementation(() => {})
  })

  it("maps Unique constraint failed to duplicate conflict toast", () => {
    filter.catch(new Error("Unique constraint failed on the fields: (`ulbId`,`wardNumber`)"), host as never)
    expect(statusCode).toBe(HttpStatus.CONFLICT)
    expect(body.message).toMatch(/duplicate code or name/i)
  })

  it("maps P2002 to duplicate conflict toast", () => {
    const err = Object.assign(new Error("Unique constraint failed"), { code: "P2002", meta: { target: ["wardCode"] } })
    filter.catch(err, host as never)
    expect(statusCode).toBe(HttpStatus.CONFLICT)
    expect(body.message).toMatch(/duplicate code or name/i)
  })

  it("maps P2002 on email to an account conflict without a database error", () => {
    const err = Object.assign(new Error("Unique constraint failed on the fields: (`email`)"), {
      code: "P2002",
      meta: { target: ["email"] },
    })
    filter.catch(err, host as never)
    expect(statusCode).toBe(HttpStatus.CONFLICT)
    expect(body.message).toBe("An account with this email already exists.")
    expect(body.message).not.toMatch(/prisma|P2002/i)
  })

  it("does NOT label generic prisma. invocation dumps as duplicate (hypothesis F)", () => {
    filter.catch(new Error("Invalid `prisma.ward.update()` invocation:\n\nRecord to update not found."), host as never)
    expect(statusCode).toBe(HttpStatus.INTERNAL_SERVER_ERROR)
    expect(body.message).not.toMatch(/duplicate code or name/i)
    expect(body.message).toMatch(/database operation failed/i)
  })

  it("asks clients to come back when every database connection is busy", () => {
    filter.catch(new Error("timeout exceeded when trying to connect"), host as never)
    expect(statusCode).toBe(HttpStatus.SERVICE_UNAVAILABLE)
    expect(headers["Retry-After"]).toBe("5")
    expect(body.message).toBe("The server is busy. Please try again in a few seconds.")
  })

  it("hides the text of unexpected errors from clients", () => {
    filter.catch(new Error("connect ECONNREFUSED 10.0.3.7:5432 user=postgres"), host as never)
    expect(statusCode).toBe(HttpStatus.INTERNAL_SERVER_ERROR)
    expect(body.message).toBe("Internal server error")
  })

  it("logs Prisma errors with a path-only route and never the query token", () => {
    const error = jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined)
    const tokenHost = {
      switchToHttp: () => ({
        getResponse: () => response,
        getRequest: () => ({ method: "GET", url: "/photos/access/photo-1?token=leak-print-token" }),
      }),
    }
    filter.catch(new Error("Invalid `prisma.photo.findUnique()` invocation"), tokenHost as never)
    const logged = error.mock.calls.map(call => call.map(String).join(" ")).join("\n")
    expect(logged).not.toContain("leak-print-token")
    expect(logged).toContain("/photos/access/photo-1")
    expect(body).toMatchObject({ path: "/photos/access/photo-1" })
  })

  it("maps missing REFRESH_PENDING enum to an actionable migrate message", () => {
    filter.catch(
      new Error(
        'Invalid `prisma.migrationJob.create()` invocation:\n\ninvalid input value for enum "MigrationJobType": "REFRESH_PENDING"'
      ),
      host as never
    )
    expect(statusCode).toBe(HttpStatus.SERVICE_UNAVAILABLE)
    expect(body.message).toMatch(/REFRESH_PENDING/i)
    expect(body.message).toMatch(/migrate deploy/i)
  })
})
