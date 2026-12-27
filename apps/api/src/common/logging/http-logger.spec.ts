import { afterEach, describe, expect, it } from "@jest/globals"
import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { createHttpLogger, redactUrl } from "./http-logger.js"

describe("HTTP request log", () => {
  let server: Server | undefined

  afterEach(() => {
    server?.close()
  })

  it("never writes session tokens, API keys, cookies or print tokens", async () => {
    const lines: string[] = []
    const logger = createHttpLogger("info", { write: (line: string) => void lines.push(line) })
    server = createServer((req, res) => {
      logger(req, res)
      res.setHeader("set-cookie", "session=leak-set-cookie")
      res.end("ok")
    })
    await new Promise<void>(resolve => server?.listen(0, resolve))
    const { port } = server.address() as AddressInfo

    const response = await fetch(`http://127.0.0.1:${port}/demand-notices/print/ward?token=leak-print&wardId=w1`, {
      headers: {
        authorization: "Bearer leak-bearer",
        cookie: "__session=leak-cookie",
        "x-api-key": "leak-api-key",
        "x-request-id": "req-1",
      },
    })
    await response.text()

    const log = lines.join("")
    expect(log).not.toContain("leak-")
    expect(log).toContain('"url":"/demand-notices/print/ward?token=[redacted]&wardId=w1"')
    expect(log).toContain('"statusCode":200')
    expect(response.headers.get("x-request-id")).toBe("req-1")
  })

  it("keeps ordinary query parameters", () => {
    expect(redactUrl("/surveys?page=2&search=abc")).toBe("/surveys?page=2&search=abc")
    expect(redactUrl("/x?a=1&X-Amz-Signature=abc&b=2")).toBe("/x?a=1&X-Amz-Signature=[redacted]&b=2")
  })
})
