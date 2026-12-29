/**
 * Fail if committed migrations drop SQL-only objects Prisma cannot describe:
 * trigram indexes, partial unique keys, or survey_audits."createdAt".
 */
import { readdir, readFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const MIGRATIONS = path.join(ROOT, "packages/database/prisma/migrations")

const REQUIRED = [
  "surveys_propertyId_trgm_idx",
  "surveys_parcelNumber_trgm_idx",
  "surveys_respondentName_trgm_idx",
  "co_owners_name_trgm_idx",
  "surveys_ulbId_propertyId_assessmentYear_active_key",
  "wards_ulbId_wardNumber_active_key",
  "wards_ulbId_wardCode_active_key",
]

const DROP_PATTERNS = [
  /DROP\s+INDEX(?:\s+IF\s+EXISTS)?\s+"?[\w]*_trgm_idx"?/i,
  /DROP\s+INDEX(?:\s+IF\s+EXISTS)?\s+"?[\w]*_active_key"?/i,
  /ALTER\s+TABLE\s+"?survey_audits"?\s+DROP\s+COLUMN(?:\s+IF\s+EXISTS)?\s+"?createdAt"?/i,
]

const dirs = (await readdir(MIGRATIONS, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort()

if (dirs.length < 27) {
  console.error(`Expected at least 27 migrations, found ${dirs.length}`)
  process.exit(1)
}

const sqlByName = new Map()
for (const dir of dirs) {
  sqlByName.set(dir, await readFile(path.join(MIGRATIONS, dir, "migration.sql"), "utf8"))
}

const combined = [...sqlByName.values()].join("\n")
const missing = REQUIRED.filter((name) => !combined.includes(name))
if (missing.length > 0) {
  console.error(`Migrations are missing required indexes: ${missing.join(", ")}`)
  process.exit(1)
}

if (!/survey_audits[\s\S]*"createdAt"/i.test(combined) && !/"createdAt"[\s\S]*survey_audits/i.test(combined)) {
  console.error('Migrations never add survey_audits."createdAt"')
  process.exit(1)
}

const dropHits = []
for (const [dir, sql] of sqlByName) {
  for (const pattern of DROP_PATTERNS) {
    if (pattern.test(sql)) dropHits.push(`${dir}: ${pattern}`)
  }
}

if (dropHits.length > 0) {
  console.error("A migration drops a guarded SQL-only object:")
  for (const hit of dropHits) console.error(`  ${hit}`)
  process.exit(1)
}

console.log(`Migration guards passed (${dirs.length} migrations).`)
