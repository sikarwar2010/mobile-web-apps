import { Controller, Get, Header, Headers, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common"
import { ConfigService } from "@nestjs/config"
import { timingSafeEqual } from "node:crypto"
import { collectDefaultMetrics, Registry } from "prom-client"
import { RedisHealthService } from "../redis/redis-health.service.js"

const metricsRegistry = new Registry()
collectDefaultMetrics({ register: metricsRegistry, prefix: "worker_" })

@Controller()
export class HealthController {
  constructor(
    private readonly redisHealthService: RedisHealthService,
    private readonly configService: ConfigService
  ) {}

  @Get("live")
  live() {
    return { status: "ok" }
  }

  @Get("metrics")
  @Header("Content-Type", metricsRegistry.contentType)
  async metrics(@Headers("authorization") authorization?: string): Promise<string> {
    assertWorkerMetricsBearer(authorization, this.configService.get<string>("METRICS_BEARER_TOKEN"))
    return metricsRegistry.metrics()
  }

  @Get("ready")
  async ready() {
    const redisReady = await this.redisHealthService.ping()
    if (!redisReady) {
      throw new ServiceUnavailableException("Redis is not ready")
    }
    return { status: "ok", redis: "ok" }
  }
}

function assertWorkerMetricsBearer(authorization: string | undefined, expectedToken: string | undefined): void {
  const expected = expectedToken?.trim() ?? ""
  if (!expected) {
    throw new UnauthorizedException("Metrics endpoint is not configured")
  }
  const header = authorization?.trim() ?? ""
  const prefix = "Bearer "
  if (!header.startsWith(prefix)) {
    throw new UnauthorizedException("Metrics scrape requires a bearer token")
  }
  const provided = header.slice(prefix.length)
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new UnauthorizedException("Metrics scrape requires a bearer token")
  }
}
