import { existsSync, readFileSync } from "node:fs"

function readDeploymentId(): string | undefined {
  // Next inlines missing process.env values as `false` in production bundles.
  const fromEnvRaw = process.env.NEXT_DEPLOYMENT_ID
  const fromEnv = typeof fromEnvRaw === "string" ? fromEnvRaw.trim() : ""
  if (fromEnv) return fromEnv
  try {
    if (!existsSync("/tmp/next-deployment-id")) return undefined
    const fromFile = readFileSync("/tmp/next-deployment-id", "utf8").trim()
    return fromFile || undefined
  } catch {
    return undefined
  }
}

function healthPayload() {
  const deploymentId = readDeploymentId()
  return {
    status: "ok",
    service: "web",
    timestamp: new Date().toISOString(),
    ...(deploymentId ? { deploymentId } : {}),
  }
}

export function GET() {
  return Response.json(healthPayload(), {
    headers: { "Cache-Control": "private, no-store" },
  })
}

export function HEAD() {
  return new Response(null, {
    status: 200,
    headers: { "Cache-Control": "private, no-store" },
  })
}
