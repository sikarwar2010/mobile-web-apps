import { describe, expect, it } from "@jest/globals"
import { prismaErrorCode, prismaUniqueFields } from "./prisma-error.util.js"

/** Shape captured from @prisma/adapter-pg 7.9 on PostgreSQL. */
const adapterError = (fields: string[]) =>
  Object.assign(new Error("Unique constraint failed"), {
    code: "P2002",
    meta: {
      modelName: "Ward",
      driverAdapterError: {
        name: "DriverAdapterError",
        cause: { originalCode: "23505", kind: "UniqueConstraintViolation", constraint: { fields } },
      },
    },
  })

describe("prismaUniqueFields", () => {
  it("reads and unquotes the driver-adapter constraint fields", () => {
    expect(prismaUniqueFields(adapterError(["email"]))).toEqual(["email"])
    expect(prismaUniqueFields(adapterError(['"ulbId"', '"wardCode"']))).toEqual(["ulbId", "wardCode"])
  })

  it("still reads meta.target", () => {
    expect(prismaUniqueFields({ code: "P2002", meta: { target: ["code"] } })).toEqual(["code"])
    expect(prismaUniqueFields({ code: "P2002", meta: { target: "email" } })).toEqual(["email"])
  })

  it("returns nothing for other errors or missing metadata", () => {
    expect(prismaUniqueFields({ code: "P2025", meta: { target: ["code"] } })).toEqual([])
    expect(prismaUniqueFields({ code: "P2002" })).toEqual([])
    expect(prismaUniqueFields(new Error("boom"))).toEqual([])
    expect(prismaErrorCode({ code: "ECONNREFUSED" })).toBeNull()
  })
})
