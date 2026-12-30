-- Restore SQL-only objects dropped by 20261228053457_apps_migration.
-- Prisma cannot describe these trigram indexes or survey_audits."createdAt".
-- Safe to re-run: IF NOT EXISTS keeps already-present objects unchanged.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS "surveys_propertyId_trgm_idx" ON "surveys" USING gin ("propertyId" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "surveys_parcelNumber_trgm_idx" ON "surveys" USING gin ("parcelNumber" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "surveys_respondentName_trgm_idx" ON "surveys" USING gin ("respondentName" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "co_owners_name_trgm_idx" ON "co_owners" USING gin ("name" gin_trgm_ops);

ALTER TABLE "survey_audits" ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
