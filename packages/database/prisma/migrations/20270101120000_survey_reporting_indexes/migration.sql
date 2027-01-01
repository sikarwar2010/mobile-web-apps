-- Indexes for dashboard totals, registry tabs and daily figures, which scanned the whole surveys table.
-- Adds indexes only; no row is changed. Each build briefly blocks writes to surveys (under a second per 100,000 rows).

CREATE INDEX IF NOT EXISTS "surveys_scope_status_idx" ON "surveys"("deletedAt", "districtId", "ulbId", "wardId", "surveyStatus", "qcStatus", "gpsAccuracyMeters");
CREATE INDEX IF NOT EXISTS "surveys_creator_status_idx" ON "surveys"("deletedAt", "createdById", "surveyStatus", "qcStatus");
CREATE INDEX IF NOT EXISTS "surveys_deletedAt_createdAt_idx" ON "surveys"("deletedAt", "createdAt");
CREATE INDEX IF NOT EXISTS "surveys_submittedAt_idx" ON "surveys"("submittedAt");
CREATE INDEX IF NOT EXISTS "surveys_approvedAt_idx" ON "surveys"("approvedAt");
CREATE INDEX IF NOT EXISTS "surveys_rejectedAt_idx" ON "surveys"("rejectedAt");

-- Every index above that starts with "deletedAt" answers the same lookups as this one.
DROP INDEX IF EXISTS "surveys_deletedAt_idx";

-- Registry search also looks at "localId". Without this index PostgreSQL could not use the other search indexes either.
-- SQL-only: Prisma cannot describe trigram indexes. scripts/ops/check-migration-guards.mjs protects it.
CREATE INDEX IF NOT EXISTS "surveys_localId_trgm_idx" ON "surveys" USING gin ("localId" gin_trgm_ops);
