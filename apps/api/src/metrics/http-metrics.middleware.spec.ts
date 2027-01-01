import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@jest/globals"
import { Controller, Get, HttpCode, HttpException, Param, Post, type INestApplication } from "@nestjs/common"
import { Test } from "@nestjs/testing"
import type { Server } from "node:http"
import { connect, type AddressInfo } from "node:net"
import request from "supertest"
import { httpMetricsMiddleware } from "./http-metrics.middleware.js"
import {
  httpRequestDuration,
  httpRequestErrorsTotal,
  httpRequestsInFlight,
  httpRequestsTotal,
} from "./metrics.registry.js"

@Controller()
class SampleController {
  @Get("surveys/:id")
  survey(@Param("id") id: string) {
    return { id }
  }

  @Get("limited")
  limited() {
    throw new HttpException("slow down", 429)
  }

  @Get("broken")
  broken() {
    throw new HttpException("broken", 500)
  }

  @Get("slow")
  async slow() {
    await new Promise(resolve => setTimeout(resolve, 300))
    return "late"
  }

  @Post("surveys")
  @HttpCode(201)
  create() {
    return {}
  }
}

async function observations() {
  const { values } = await httpRequestDuration.get()
  return values.filter(value => value.metricName?.endsWith("_count")).map(({ labels, value }) => ({ ...labels, value }))
}

describe("httpMetricsMiddleware", () => {
  let app: INestApplication
  const http = () => request(app.getHttpServer() as Server)

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [SampleController] }).compile()
    app = moduleRef.createNestApplication({ logger: false })
    app.use(httpMetricsMiddleware)
    await app.listen(0, "127.0.0.1")
  })

  afterAll(() => app.close())

  beforeEach(() => {
    httpRequestDuration.reset()
    httpRequestsTotal.reset()
    httpRequestErrorsTotal.reset()
    httpRequestsInFlight.reset()
  })

  it("groups different ids under one route template", async () => {
    await http().get("/surveys/a1?token=secret")
    await http().get("/surveys/b2")
    expect(await observations()).toEqual([{ method: "GET", route: "/surveys/:id", status_class: "2xx", value: 2 }])
    expect(JSON.stringify(await httpRequestsTotal.get())).not.toMatch(/a1|b2|secret/)
  })

  it("gives unknown paths one shared label", async () => {
    await http().get("/wp-admin")
    await http().get("/.env")
    expect(await observations()).toEqual([{ method: "GET", route: "unmatched", status_class: "4xx", value: 2 }])
  })

  it("records throttled, failed and unparseable requests", async () => {
    await http().get("/limited")
    await http().get("/broken")
    await http().post("/surveys").set("content-type", "application/json").send("{bad")
    const kinds = (await httpRequestErrorsTotal.get()).values.map(value => value.labels.kind)
    expect(kinds).toEqual(["throttled", "server"])
    expect(await observations()).toHaveLength(3)
  })

  it("observes an abandoned request once, as closed by the client", async () => {
    const { port } = (app.getHttpServer() as Server).address() as AddressInfo
    await new Promise<void>(resolve => {
      const socket = connect(port, "127.0.0.1", () => {
        socket.write("GET /slow HTTP/1.1\r\nHost: x\r\n\r\n")
        setTimeout(() => socket.destroy(), 50)
      })
      socket.on("close", () => resolve())
    })
    await new Promise(resolve => setTimeout(resolve, 400))
    expect(await observations()).toEqual([{ method: "GET", route: "/slow", status_class: "4xx", value: 1 }])
    expect((await httpRequestErrorsTotal.get()).values[0]?.labels.kind).toBe("client_closed")
    expect((await httpRequestsInFlight.get()).values[0]?.value).toBe(0)
  })
})
