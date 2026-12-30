/**
 * Production dependency audit.
 * Fails on high/critical findings except documented Prisma and Expo transitives
 * that cannot be upgraded without a major bump of those toolchains.
 */
import { spawnProcessSync } from "../../apps/mobile/scripts/run-process.mjs"

const ALLOWED_HIGH = new Set(["deepmerge-ts", "decode-uri-component"])

const result = spawnProcessSync("pnpm", ["audit", "--prod", "--json"], {
  encoding: "utf8",
})

const raw = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim()
let report
try {
  report = JSON.parse(raw)
} catch {
  console.error(raw || "pnpm audit produced no JSON")
  process.exit(result.status === 0 ? 0 : 1)
}

const advisories = Object.values(report.advisories ?? {})
const unexpected = []
for (const advisory of advisories) {
  const severity = String(advisory.severity ?? "")
  if (severity !== "high" && severity !== "critical") continue
  const name = String(advisory.module_name ?? advisory.moduleName ?? "")
  if (ALLOWED_HIGH.has(name)) {
    console.warn(`Accepted transitive ${severity}: ${name} (${advisory.title ?? advisory.url ?? ""})`)
    continue
  }
  unexpected.push(`${severity} ${name}: ${advisory.title ?? ""}`)
}

if (unexpected.length > 0) {
  console.error("Unexpected high/critical production advisories:")
  for (const line of unexpected) console.error(`- ${line}`)
  process.exit(1)
}

console.log("Production audit passed with only documented Prisma/Expo transitive highs.")
