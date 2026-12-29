#!/usr/bin/env node
/**
 * Read-only field-staff geography audit.
 * Lists active SURVEYOR / FIELD_SUPERVISOR / QC_SUPERVISOR assignments with missing geography.
 * Does not assign, update, or delete any row.
 *
 * Usage: node ./scripts/ops/audit-field-staff-geo.mjs
 * Requires DATABASE_URL.
 */
import pg from "../../packages/database/node_modules/pg/lib/index.js"

const FIELD_ROLES = ["SURVEYOR", "FIELD_SUPERVISOR", "QC_SUPERVISOR"]

const connectionString = process.env.DATABASE_URL?.trim()
if (!connectionString) {
  console.error("DATABASE_URL is required")
  process.exit(1)
}

const client = new pg.Client({ connectionString })
await client.connect()

try {
  const result = await client.query(
    `
    SELECT
      utr.id AS "assignmentId",
      u.id AS "userId",
      u.email,
      u."fullName",
      r.name AS "roleName",
      utr."stateId",
      utr."districtId",
      utr."ulbId",
      utr."wardId"
    FROM user_tenant_roles utr
    INNER JOIN users u ON u.id = utr."userId"
    INNER JOIN roles r ON r.id = utr."roleId"
    WHERE utr."isActive" = true
      AND u."isActive" = true
      AND r.name = ANY($1::text[])
      AND (utr."stateId" IS NULL OR utr."districtId" IS NULL OR utr."ulbId" IS NULL)
    ORDER BY utr."assignedAt" ASC
    `,
    [FIELD_ROLES]
  )

  const items = result.rows.map((row) => ({
    ...row,
    reason: "Field role is missing State, District, or ULB",
  }))

  console.log(JSON.stringify({ generatedAt: new Date().toISOString(), count: items.length, items }, null, 2))
} finally {
  await client.end()
}
