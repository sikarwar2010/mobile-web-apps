import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { AxiosError } from "axios"
import { createQueryClientStore, shouldRetryQuery } from "./query-client.ts"

const failed = (status) => new AxiosError("x", "ERR", undefined, undefined, { status })

describe("web query cache", () => {
  it("never shows one account's data to the next", () => {
    const clientFor = createQueryClientStore()
    const loading = clientFor(null)
    const first = clientFor("user_a")
    assert.equal(first.client, loading.client, "requests made while Clerk loads must not be repeated")
    first.client.setQueryData(["surveys"], ["private"])
    assert.equal(clientFor("user_a").client, first.client)

    const signedOut = clientFor(null)
    assert.notEqual(signedOut.id, first.id)
    assert.equal(clientFor("user_b").client.getQueryData(["surveys"]), undefined)
  })

  it("starts empty when the account changes without a sign-out", () => {
    const clientFor = createQueryClientStore()
    clientFor("user_a").client.setQueryData(["surveys"], ["private"])
    assert.equal(clientFor("user_b").client.getQueryData(["surveys"]), undefined)
  })

  it("repeats only failures that can pass by themselves, once", () => {
    for (const status of [400, 401, 403, 404, 409, 422, 429]) assert.equal(shouldRetryQuery(0, failed(status)), false)
    for (const status of [500, 502, 503]) assert.equal(shouldRetryQuery(0, failed(status)), true)
    assert.equal(shouldRetryQuery(0, new AxiosError("Network Error", "ERR_NETWORK")), true)
    assert.equal(shouldRetryQuery(1, failed(503)), false)
  })
})
