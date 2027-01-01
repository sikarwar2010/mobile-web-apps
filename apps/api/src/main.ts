import { ValidationPipe } from "@nestjs/common"
import { ConfigService } from "@nestjs/config"
import { NestFactory } from "@nestjs/core"
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger"
import compression from "compression"
import helmet from "helmet"
import { AppModule } from "./app.module.js"
import { createHttpLogger } from "./common/logging/http-logger.js"
import { httpMetricsMiddleware } from "./metrics/http-metrics.middleware.js"
import { TRAEFIK_TRUST_PROXY } from "./config/trust-proxy.js"

async function bootstrap() {
  // rawBody required for Clerk webhook Svix signature verification.
  const app = await NestFactory.create(AppModule, { rawBody: true })
  const configService = app.get(ConfigService)
  const nodeEnv = configService.get<string>("NODE_ENV") ?? "development"

  app.enableShutdownHooks()
  // One private-network hop (Traefik on dokploy-network / traefik-public). Not `true`.
  const httpServer = app.getHttpAdapter().getInstance() as { set: (setting: string, value: string) => void }
  httpServer.set("trust proxy", TRAEFIK_TRUST_PROXY)

  let closing = false
  const shutdown = async () => {
    if (closing) return
    closing = true
    await app.close()
    process.exit(0)
  }

  process.once("SIGTERM", () => {
    void shutdown()
  })
  process.once("SIGINT", () => {
    void shutdown()
  })

  // First, so the measured time covers everything after it.
  app.use(httpMetricsMiddleware)
  app.use(helmet())
  app.use(compression())
  app.use(createHttpLogger(configService.get<string>("LOG_LEVEL") ?? (nodeEnv === "production" ? "info" : "debug")))

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      transformOptions: { enableImplicitConversion: true },
    })
  )

  const corsOrigin = configService.get<string>("CORS_ORIGIN") ?? "http://localhost:3000"
  app.enableCors({
    origin: corsOrigin.split(",").map(origin => origin.trim()),
    credentials: true,
    // Browsers hide these from scripts unless they are listed.
    exposedHeaders: ["Retry-After", "X-Request-Id"],
  })

  const swaggerFlag = configService.get<string>("SWAGGER_ENABLED")
  const swaggerEnabled = swaggerFlag === "true" || (swaggerFlag !== "false" && nodeEnv !== "production")
  if (swaggerEnabled) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle("Municipal Property Tax Survey API")
      .setDescription("NestJS backend for survey management with Clerk auth, RBAC, S3, and reporting")
      .setVersion("1.0")
      .addBearerAuth()
      .build()
    const document = SwaggerModule.createDocument(app, swaggerConfig)
    SwaggerModule.setup("docs", app, document)
  }

  // Keep bootstrap generic: environment validation owns fail-fast configuration checks.
  const bootstrapAdmins = (configService.get<string>("BOOTSTRAP_ADMIN_CLERK_USER_IDS") ?? "")
    .split(",")
    .map(id => id.trim())
    .filter(Boolean)
  if (bootstrapAdmins.length > 0) {
    console.log(`BOOTSTRAP_ADMIN_CLERK_USER_IDS configured (${bootstrapAdmins.length} id(s))`)
  } else {
    console.warn(
      "BOOTSTRAP_ADMIN_CLERK_USER_IDS is empty — new accounts wait for approval; create the first ADMIN with `pnpm admin:promote`"
    )
  }

  const port = configService.get<number>("PORT") ?? configService.get<number>("APP_PORT") ?? 4000
  // Bind all interfaces so Docker / Swarm / Traefik can reach the container.
  const host = configService.get<string>("HOSTNAME") ?? "0.0.0.0"
  await app.listen(port, host)
}

void bootstrap()
