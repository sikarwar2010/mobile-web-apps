/**
 * Fail if committed migrations leave SQL-only objects missing:
 * trigram indexes, partial unique keys, or survey_audits."createdAt".
 *
 * Historical DROP statements are allowed only when a later migration restores
 * the object. Applied migrations are never rewritten.
 */
import { readdir, readFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const MIGRATIONS = path.join(ROOT, "packages/database/prisma/migrations")

const REQUIRED_INDEXES = [
  "surveys_propertyId_trgm_idx",
  "surveys_parcelNumber_trgm_idx",
  "surveys_respondentName_trgm_idx",
  "surveys_localId_trgm_idx",
  "co_owners_name_trgm_idx",
  "surveys_ulbId_propertyId_assessmentYear_active_key",
  "wards_ulbId_wardNumber_active_key",
  "wards_ulbId_wardCode_active_key",
]

const dirs = (await readdir(MIGRATIONS, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort()

if (dirs.length < 27) {
  console.error(`Expected at least 27 migrations, found ${dirs.length}`)
  process.exit(1)
}

const presentIndexes = new Set()
let createdAtPresent = false

for (const dir of dirs) {
  const sql = await readFile(path.join(MIGRATIONS, dir, "migration.sql"), "utf8")
  for (const name of REQUIRED_INDEXES) {
    const created = new RegExp(`CREATE(?:\\s+UNIQUE)?\\s+INDEX(?:\\s+IF\\s+NOT\\s+EXISTS)?\\s+"?${name}"?`, "i")
    const dropped = new RegExp(`DROP\\s+INDEX(?:\\s+IF\\s+EXISTS)?\\s+"?${name}"?`, "i")
    if (created.test(sql)) presentIndexes.add(name)
    if (dropped.test(sql)) presentIndexes.delete(name)
  }
  if (/ALTER\s+TABLE\s+"?survey_audits"?\s+ADD\s+COLUMN(?:\s+IF\s+NOT\s+EXISTS)?\s+"?createdAt"?/i.test(sql)) {
    createdAtPresent = true
  }
  if (/ALTER\s+TABLE\s+"?survey_audits"?\s+DROP\s+COLUMN(?:\s+IF\s+EXISTS)?\s+"?createdAt"?/i.test(sql)) {
    createdAtPresent = false
  }
}

const missing = REQUIRED_INDEXES.filter((name) => !presentIndexes.has(name))
if (missing.length > 0) {
  console.error(`Migrations leave required indexes missing: ${missing.join(", ")}`)
  process.exit(1)
}

if (!createdAtPresent) {
  console.error('Migrations leave survey_audits."createdAt" missing')
  process.exit(1)
}

console.log(`Migration guards passed (${dirs.length} migrations).`)
