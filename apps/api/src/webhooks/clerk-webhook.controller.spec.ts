import { createHmac, randomBytes } from "node:crypto"
import { beforeEach, describe, expect, it, jest } from "@jest/globals"
import { BadRequestException } from "@nestjs/common"
import type { ConfigService } from "@nestjs/config"
import { ClerkWebhookController } from "./clerk-webhook.controller.js"
import type { ClerkWebhookService } from "./clerk-webhook.service.js"

function signingSecret(): string {
  return `whsec_${randomBytes(24).toString("base64")}`
}

function signPayload(secret: string, id: string, timestamp: string, body: string): string {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64")
  const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64")
  return `v1,${signature}`
}

function webhookRequest(body: string) {
  return {
    rawBody: Buffer.from(body),
    protocol: "https",
    get: () => "api.survey.ringerlabs.com",
    originalUrl: "/webhooks/clerk",
  }
}

describe("ClerkWebhookController", () => {
  let controller: ClerkWebhookController
  const handleEvent = jest.fn()

  beforeEach(() => {
    jest.clearAllMocks()
    handleEvent.mockResolvedValue({ handled: true, action: "created" })
    const config = {
      get: jest.fn((key: string) => (key === "CLERK_WEBHOOK_SIGNING_SECRET" ? undefined : undefined)),
    } as unknown as ConfigService
    const service = { handleEvent } as unknown as ClerkWebhookService
    controller = new ClerkWebhookController(config, service)
  })

  it("rejects when signing secret is not configured", async () => {
    await expect(controller.handleClerk(webhookRequest("{}") as never, {})).rejects.toBeInstanceOf(BadRequestException)
    expect(handleEvent).not.toHaveBeenCalled()
  })

  it("rejects when raw body is missing", async () => {
    const config = {
      get: jest.fn(() => "whsec_test"),
    } as unknown as ConfigService
    const service = { handleEvent } as unknown as ClerkWebhookService
    controller = new ClerkWebhookController(config, service)

    await expect(
      controller.handleClerk(
        { rawBody: undefined, protocol: "https", get: () => "localhost", originalUrl: "/webhooks/clerk" } as never,
        {}
      )
    ).rejects.toBeInstanceOf(BadRequestException)
  })

  it("accepts a webhook with a valid Standard Webhooks signature", async () => {
    const secret = signingSecret()
    const body = JSON.stringify({
      type: "user.created",
      data: { id: "user_test", email_addresses: [{ email_address: "a@example.com" }] },
    })
    const id = "msg_test_valid"
    const timestamp = String(Math.floor(Date.now() / 1000))
    const config = {
      get: jest.fn(() => secret),
    } as unknown as ConfigService
    const service = { handleEvent } as unknown as ClerkWebhookService
    controller = new ClerkWebhookController(config, service)

    const result = await controller.handleClerk(webhookRequest(body) as never, {
      "svix-id": id,
      "svix-timestamp": timestamp,
      "svix-signature": signPayload(secret, id, timestamp, body),
    })

    expect(result).toMatchObject({ received: true, type: "user.created" })
    expect(handleEvent).toHaveBeenCalledTimes(1)
  })

  it("rejects a webhook with an invalid signature", async () => {
    const secret = signingSecret()
    const body = JSON.stringify({ type: "user.created", data: { id: "user_test" } })
    const timestamp = String(Math.floor(Date.now() / 1000))
    const config = {
      get: jest.fn(() => secret),
    } as unknown as ConfigService
    const service = { handleEvent } as unknown as ClerkWebhookService
    controller = new ClerkWebhookController(config, service)

    await expect(
      controller.handleClerk(webhookRequest(body) as never, {
        "svix-id": "msg_test_invalid",
        "svix-timestamp": timestamp,
        "svix-signature": "v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
      })
    ).rejects.toBeInstanceOf(BadRequestException)
    expect(handleEvent).not.toHaveBeenCalled()
  })
})
