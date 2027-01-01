#!/usr/bin/env node
/**
 * Checks NEXT_PUBLIC_GOOGLE_MAPS_API_KEY the way a browser on the given site would use it. Never prints the key.
 *
 *   pnpm verify:google-maps-key -- --referer https://survey.ringerlabs.com/
 *
 * Only the Static Maps API (demand notices) answers outside a browser. Google checks the Maps JavaScript API (survey
 * map) only in the page, so open a survey with GPS coordinates to confirm that one.
 */
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const NAME = "NEXT_PUBLIC_GOOGLE_MAPS_API_KEY"
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

/** Same order as Next.js: the process, then the repo-root env files. */
function readKey() {
  const fromProcess = process.env[NAME]?.trim()
  if (fromProcess) return { key: fromProcess, source: "the environment" }
  for (const file of [".env.local", ".env.development", ".env"]) {
    const filePath = path.join(ROOT, file)
    if (!existsSync(filePath)) continue
    const line = readFileSync(filePath, "utf8").match(new RegExp(`^\\s*${NAME}\\s*=(.*)$`, "m"))
    const key = line?.[1].trim().replace(/^["']|["']$/g, "")
    if (key) return { key, source: file }
  }
  return null
}

const flag = process.argv.findIndex((arg) => arg === "--referer" || arg === "--referrer")
const referer = (flag >= 0 && process.argv[flag + 1]) || "http://localhost:3000/"

const found = readKey()
if (!found) {
  console.error(`${NAME} is not set.`)
  process.exitCode = 1
} else if (!/^AIza[\w-]{35}$/.test(found.key)) {
  console.error(`${NAME} in ${found.source} is not a Google API key.`)
  process.exitCode = 1
} else {
  const query = new URLSearchParams({ center: "28.8386,78.7733", zoom: "14", size: "100x100", key: found.key })
  const response = await fetch(`https://maps.googleapis.com/maps/api/staticmap?${query}`, {
    headers: { Referer: referer },
    signal: AbortSignal.timeout(20_000),
  })
  if (response.ok && response.headers.get("content-type")?.startsWith("image/")) {
    console.log(`ok  Static Maps API accepts the key from ${found.source} for ${referer}`)
    console.log("    Now open a survey with GPS coordinates to confirm the Maps JavaScript API.")
  } else {
    const reason = (await response.text()).replaceAll(found.key, "[key]").slice(0, 300)
    console.error(`Google refused the key for ${referer} (HTTP ${response.status}): ${reason}`)
    console.error("Check billing, the enabled APIs, and the key's website restrictions.")
    process.exitCode = 1
  }
}
