/**
 * Fills an isolated, migrated database with synthetic surveys for load tests. No real people or addresses.
 *
 *   PERF_DATABASE_URL=<local database ending in _perf> node scripts/load/seed-perf-db.mjs
 *
 * Needs `pnpm --filter @workspace/database build` and applied migrations. PERF_SURVEYS changes the size.
 */
import { createRequire } from "node:module"
import {
  createPrismaClient,
  seedPermissionsAndRoles,
  seedReferenceCatalogs,
} from "../../packages/database/dist/index.js"
import { requirePerfDatabase } from "./guard.mjs"

const pg = createRequire(new URL("../../packages/database/package.json", import.meta.url))("pg")
const connectionString = requirePerfDatabase(process.env.PERF_DATABASE_URL)
const SURVEYS = Number(process.env.PERF_SURVEYS ?? 100_000)
const SURVEYORS = 500

const prisma = createPrismaClient({ connectionString })
await seedPermissionsAndRoles(prisma)
await seedReferenceCatalogs(prisma)
await prisma.$disconnect()

const db = new pg.Client({ connectionString })
await db.connect()
if ((await db.query("SELECT 1 FROM surveys LIMIT 1")).rowCount) {
  console.log("Already seeded")
  process.exit(0)
}

const pick = (values, seed) => `(ARRAY[${values.map((v) => `'${v}'`).join(",")}])[1 + (${seed}) % ${values.length}]`

await db.query(`
BEGIN;
INSERT INTO states (id, name, code, "updatedAt") VALUES ('st-1', 'Perf State', 'PS', now());
INSERT INTO districts (id, "stateId", name, code, "updatedAt")
  SELECT 'di-' || d, 'st-1', 'Perf District ' || d, 'PD' || chr(64 + d), now() FROM generate_series(1, 3) d;
INSERT INTO ulbs (id, "districtId", name, code, type, "updatedAt")
  SELECT 'ul-' || u, 'di-' || (1 + (u - 1) / 2), 'Perf City ' || u, 'PC' || chr(64 + u), 'MUNICIPAL_COUNCIL', now()
  FROM generate_series(1, 6) u;
INSERT INTO wards (id, "ulbId", "wardNumber", "wardName", "updatedAt")
  SELECT 'wa-' || u || '-' || w, 'ul-' || u, w::text, 'Ward ' || w || ' city ' || u, now()
  FROM generate_series(1, 6) u, generate_series(1, 25) w;

-- lastLoginAt in the future keeps the API from refreshing profiles from Clerk during a test.
INSERT INTO users (id, "clerkUserId", email, "fullName", "lastLoginAt", "updatedAt")
  SELECT k || '-' || n, 'user_' || k || '_' || n, k || n || '@perf.invalid', 'Perf ' || k || ' ' || n, now() + interval '30 days', now()
  FROM (VALUES ('admin', 100), ('qc', 50), ('surveyor', ${SURVEYORS})) kinds(k, c), generate_series(1, c) n;
INSERT INTO user_tenant_roles (id, "userId", "roleId", "assignedBy")
  SELECT 'r-' || u.id, u.id, r.id, u.id FROM users u JOIN roles r ON r.name = 'ADMIN' WHERE u.id LIKE 'admin-%';
INSERT INTO user_tenant_roles (id, "userId", "roleId", "assignedBy", "stateId", "districtId", "ulbId")
  SELECT 'r-' || u.id, u.id, r.id, 'admin-1', 'st-1', l."districtId", l.id
  FROM users u JOIN roles r ON r.name = 'QC_SUPERVISOR'
  JOIN ulbs l ON l.id = 'ul-' || (1 + split_part(u.id, '-', 2)::int % 6) WHERE u.id LIKE 'qc-%';
INSERT INTO user_tenant_roles (id, "userId", "roleId", "assignedBy", "stateId", "districtId", "ulbId", "wardId")
  SELECT 'r-' || u.id, u.id, r.id, 'admin-1', 'st-1', l."districtId", l.id,
         'wa-' || (1 + split_part(u.id, '-', 2)::int % 6) || '-' || (1 + (split_part(u.id, '-', 2)::int / 6) % 25)
  FROM users u JOIN roles r ON r.name = 'SURVEYOR'
  JOIN ulbs l ON l.id = 'ul-' || (1 + split_part(u.id, '-', 2)::int % 6) WHERE u.id LIKE 'surveyor-%';

INSERT INTO surveys (id, "stateId", "districtId", "ulbId", "wardId", "createdById", "assignedToId", "assignedAt",
  "propertyId", "parcelNumber", "unitSubNo", "wardNumber", "ulbCode", "respondentName", "relationshipWithOwner",
  "mobileNumber", "houseDoorNo", locality, colony, city, "pinCode", "ownershipType", "propertyUse", "propertyType",
  situation, "roadType", "taxRateZone", "assessmentYear", "waterConnection", "sourceOfWater", "sanitationType",
  "solidWasteCollection", "plotAreaSqFt", latitude, longitude, "gpsAccuracyMeters", "surveyStatus", "qcStatus",
  "submittedAt", "approvedAt", "rejectedAt", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, 'st-1', l."districtId", l.id, t."wardId", t."userId", t."userId", c.at,
  l.code || '-' || lpad(w."wardNumber", 3, '0') || '-' || lpad(n::text, 6, '0'), n::text, '1', w."wardNumber", l.code,
  ${pick(["Asha", "Ravi", "Meena", "Imran", "Sunita", "Arjun", "Farah", "Vijay", "Kiran", "Nadia"], "n * 7")} || ' Sample ' || n,
  'SELF', '9' || lpad((n * 7919 % 1000000000)::text, 9, '0'), 'H-' || n, 'Locality ' || n % 400, 'Colony ' || n % 90,
  l.name, '244' || lpad((n % 999)::text, 3, '0'), 'INDIVIDUAL',
  ${pick(["RESIDENTIAL", "RESIDENTIAL", "COMMERCIAL", "OPEN_LAND", "MIX_PROPERTY"], "n")}::"PropertyUse", 'RESIDENTIAL_SELF',
  ${pick(["MAIN_MARKET", "MAIN_ROAD", "INTERIOR"], "n")}::"Situation", ${pick(["RCC", "DAMBAR", "KACCHA"], "n")}::"RoadType",
  'BELOW_9M', 'AY_2026_2027', 'YES', 'GOVERNMENT_TAP', 'SEWER_SYSTEM', true, 400 + n % 3000,
  28.5 + (n % 1000) / 10000.0, 78.5 + (n % 977) / 10000.0, 3 + n % 20, s.status::"SurveyStatus",
  (CASE s.status WHEN 'APPROVED' THEN 'APPROVED' WHEN 'REJECTED' THEN 'REJECTED' ELSE 'PENDING' END)::"QcStatus",
  CASE WHEN s.status IN ('SUBMITTED', 'APPROVED', 'REJECTED', 'REOPENED') THEN c.at + interval '2 hours' END,
  CASE WHEN s.status = 'APPROVED' THEN c.at + interval '1 day' END,
  CASE WHEN s.status = 'REJECTED' THEN c.at + interval '1 day' END, c.at, c.at + interval '2 hours'
FROM generate_series(1, ${SURVEYS}) n
JOIN user_tenant_roles t ON t.id = 'r-surveyor-' || (1 + n % ${SURVEYORS})
JOIN wards w ON w.id = t."wardId" JOIN ulbs l ON l.id = t."ulbId"
CROSS JOIN LATERAL (SELECT now() - (n::bigint * 31536000 / ${SURVEYS}) * interval '1 second' AS at) c
CROSS JOIN LATERAL (SELECT ${pick(["APPROVED", "APPROVED", "APPROVED", "APPROVED", "APPROVED", "SUBMITTED", "SUBMITTED", "REJECTED", "IN_PROGRESS", "DRAFT"], "n / 3")} AS status) s;

INSERT INTO floors (id, "surveyId", "floorPosition", "usageFactor", "constructionType", "areaSqFt", "updatedAt")
  SELECT 'f-' || s.id, s.id, e.p::"FloorPosition", e.u::"usageFactor", e.c::"ConstructionType", 600, now()
  FROM surveys s, (SELECT (enum_range(NULL::"FloorPosition"))[1]::text p, (enum_range(NULL::"usageFactor"))[1]::text u,
    (enum_range(NULL::"ConstructionType"))[1]::text c) e;
INSERT INTO co_owners (id, "surveyId", "ownerIndex", name, "fatherOrHusbandName", mobile, "updatedAt")
  SELECT 'c-' || s.id, s.id, 1, s."respondentName", 'Parent ' || s."houseDoorNo", s."mobileNumber", now() FROM surveys s;
INSERT INTO photos (id, "surveyId", "photoType", url, "storageProvider", bucket, "objectKey", "mimeType", "updatedAt")
  SELECT 'p-' || t || s.id, s.id, t::"PhotoType", 'https://storage.invalid/' || s.id, 'MINIO', 'perf', 'uploads/' || s.id || t, 'image/jpeg', now()
  FROM surveys s, unnest(ARRAY['FRONT', 'SIDE']) t;
INSERT INTO survey_audits (id, "surveyId", action, "changedBy", "changedAt", "eventType", source, "newStatus")
  SELECT 'a1-' || id, id, 'CREATED', "createdById", "createdAt", 'SURVEY_CREATED', 'MOBILE', 'DRAFT' FROM surveys
  UNION ALL SELECT 'a2-' || id, id, 'SUBMITTED', "createdById", "submittedAt", 'SURVEY_SUBMITTED', 'MOBILE', 'SUBMITTED' FROM surveys WHERE "submittedAt" IS NOT NULL
  UNION ALL SELECT 'a3-' || id, id, 'APPROVED', 'qc-1', "approvedAt", 'SURVEY_APPROVED', 'WEB', 'APPROVED' FROM surveys WHERE "approvedAt" IS NOT NULL
  UNION ALL SELECT 'a4-' || id, id, 'REJECTED', 'qc-2', "rejectedAt", 'SURVEY_REJECTED', 'WEB', 'REJECTED' FROM surveys WHERE "rejectedAt" IS NOT NULL;
INSERT INTO notifications (id, "userId", type, "surveyId", message, "eventId", "readAt", "createdAt")
  SELECT 'n-' || u.id || '-' || n, u.id, 'SURVEY_SUBMITTED', NULL, 'Sample notification ' || n, 'e-' || n,
    CASE WHEN n > 20 THEN now() END, now() - n * interval '1 hour'
  FROM users u, generate_series(1, 200) n;
COMMIT;`)
await db.query("CREATE EXTENSION IF NOT EXISTS pg_stat_statements")
await db.query("VACUUM ANALYZE")
console.log(
  (
    await db.query(`SELECT (SELECT count(*) FROM surveys) surveys, (SELECT count(*) FROM photos) photos,
  (SELECT count(*) FROM survey_audits) audits, pg_size_pretty(pg_database_size(current_database())) size`)
  ).rows[0]
)
await db.end()
