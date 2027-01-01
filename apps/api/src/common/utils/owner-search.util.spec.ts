import { describe, expect, it, jest } from "@jest/globals"
import { indexedOwnerClauses, ownerSearchClauses } from "./owner-search.util.js"

const reader = (count: number) => {
  const findMany = jest.fn(() => Promise.resolve(Array.from({ length: count }, (_, i) => ({ surveyId: `s-${i}` }))))
  return { findMany, db: { coOwner: { findMany } } }
}

describe("indexedOwnerClauses", () => {
  it("replaces the co-owner relation by the surveys found and keeps the other clauses", async () => {
    const clauses = ownerSearchClauses("Ram")
    const result = await indexedOwnerClauses(reader(2).db, clauses, "Ram")
    expect(result[0]).toEqual({ id: { in: ["s-0", "s-1"] } })
    expect(result[1]).toBe(clauses[1])
  })

  it("finds nothing by co-owner when no name matches", async () => {
    expect((await indexedOwnerClauses(reader(0).db, ownerSearchClauses("Ram"), "Ram"))[0]).toEqual({ id: { in: [] } })
  })

  it("never cuts a broad search short: too many matches fall back to the relation", async () => {
    const clauses = ownerSearchClauses("Kumar")
    expect(await indexedOwnerClauses(reader(501).db, clauses, "Kumar")).toBe(clauses)
  })

  it("does not look up names when no index can help or owners are not searched", async () => {
    const { db, findMany } = reader(1)
    await indexedOwnerClauses(db, ownerSearchClauses("Ra"), "Ra")
    await indexedOwnerClauses(db, [{ parcelNumber: "12" }], "parcel 12")
    expect(findMany).not.toHaveBeenCalled()
  })
})
