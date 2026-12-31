-- Non-destructive: business audit metadata, edit sessions, and persisted notifications.
-- Historical survey_audits rows are preserved. Partial unique index is SQL-only.

ALTER TABLE "survey_audits" ADD COLUMN IF NOT EXISTS "eventType" TEXT;
ALTER TABLE "survey_audits" ADD COLUMN IF NOT EXISTS "source" TEXT;
ALTER TABLE "survey_audits" ADD COLUMN IF NOT EXISTS "operationId" TEXT;
ALTER TABLE "survey_audits" ADD COLUMN IF NOT EXISTS "previousStatus" TEXT;
ALTER TABLE "survey_audits" ADD COLUMN IF NOT EXISTS "newStatus" TEXT;

CREATE INDEX IF NOT EXISTS "survey_audits_eventType_changedAt_idx" ON "survey_audits"("eventType", "changedAt");
CREATE UNIQUE INDEX IF NOT EXISTS "survey_audits_surveyId_operationId_key"
  ON "survey_audits"("surveyId", "operationId")
  WHERE "operationId" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "survey_edit_sessions" (
    "id" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "changedFields" JSONB NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "survey_edit_sessions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "survey_edit_sessions_operationId_key" ON "survey_edit_sessions"("operationId");
CREATE INDEX IF NOT EXISTS "survey_edit_sessions_surveyId_actorId_completedAt_idx" ON "survey_edit_sessions"("surveyId", "actorId", "completedAt");
CREATE INDEX IF NOT EXISTS "survey_edit_sessions_lastActivityAt_idx" ON "survey_edit_sessions"("lastActivityAt");

ALTER TABLE "survey_edit_sessions" DROP CONSTRAINT IF EXISTS "survey_edit_sessions_surveyId_fkey";
ALTER TABLE "survey_edit_sessions" ADD CONSTRAINT "survey_edit_sessions_surveyId_fkey" FOREIGN KEY ("surveyId") REFERENCES "surveys"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "survey_edit_sessions" DROP CONSTRAINT IF EXISTS "survey_edit_sessions_actorId_fkey";
ALTER TABLE "survey_edit_sessions" ADD CONSTRAINT "survey_edit_sessions_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "notifications" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "surveyId" TEXT,
    "message" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "notifications_userId_eventId_key" ON "notifications"("userId", "eventId");
CREATE INDEX IF NOT EXISTS "notifications_userId_readAt_createdAt_idx" ON "notifications"("userId", "readAt", "createdAt");
CREATE INDEX IF NOT EXISTS "notifications_surveyId_idx" ON "notifications"("surveyId");

ALTER TABLE "notifications" DROP CONSTRAINT IF EXISTS "notifications_userId_fkey";
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notifications" DROP CONSTRAINT IF EXISTS "notifications_surveyId_fkey";
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_surveyId_fkey" FOREIGN KEY ("surveyId") REFERENCES "surveys"("id") ON DELETE SET NULL ON UPDATE CASCADE;
