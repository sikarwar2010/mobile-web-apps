import { loadEnvConfig } from "@next/env"
import type { NextConfig } from "next"
import { existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

function resolveMonorepoRoot(): string {
  const fromConfig = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
  const fromCwd = path.resolve(process.cwd(), "../..")
  const candidates = [fromConfig, fromCwd, process.cwd()]
  for (const candidate of candidates) {
    if (existsSync(path.join(candidate, "pnpm-workspace.yaml"))) {
      return candidate
    }
  }
  return fromConfig
}

function skipEnvFiles(): boolean {
  return process.env.SKIP_ENV_FILES === "1"
}

function sanitizeDeploymentId(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  const sanitized = trimmed.replace(/[^a-zA-Z0-9_-]/g, "")
  return sanitized.length > 0 ? sanitized : undefined
}

// Repo-root env files (same as Nest / Prisma / Compose). Next already loaded
// `apps/web` and cached that result, so force a reload from the monorepo root.
// Development must pass `dev: true` or `@next/env` skips `.env.development`.
// Production containers set SKIP_ENV_FILES=1 so a leftover `.env.production`
// cannot override Dokploy / Compose injection.
const monorepoRoot = resolveMonorepoRoot()
if (!skipEnvFiles()) {
  loadEnvConfig(monorepoRoot, process.env.NODE_ENV === "development", console, true)
}

const mapsApiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() ?? ""
const deploymentId = sanitizeDeploymentId(process.env.NEXT_DEPLOYMENT_ID)

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: monorepoRoot,
  transpilePackages: ["@workspace/ui", "@workspace/validation"],
  experimental: {
    authInterrupts: true,
  },
  poweredByHeader: false,
  compress: true,
  ...(deploymentId ? { deploymentId } : {}),
  // Dev uses `next dev --webpack` (see package.json) to avoid Turbopack panics in this monorepo.
  // Production `next build` keeps the Next 16 default bundler.
  ...(mapsApiKey
    ? {
        env: {
          NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: mapsApiKey,
        },
      }
    : {}),
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(self)",
          },
        ],
      },
      ...(process.env.NODE_ENV === "production"
        ? [
            {
              // Hashed `/_next/static` assets already get immutable caching from Next.js.
              source: "/((?!_next/static|_next/image|favicon.ico).*)",
              headers: [{ key: "Cache-Control", value: "private, no-store" }],
            },
          ]
        : []),
    ]
  },
}

export default nextConfig
