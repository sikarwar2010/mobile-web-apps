import type { Prisma } from "@workspace/database"
import { randomBytes } from "node:crypto"

type SurveyAuditWriteClient = {
  $executeRawUnsafe: (query: string, ...values: unknown[]) => Promise<number>
}

export type SurveyAuditWriteInput = {
  surveyId: string
  action: string
  changedBy: string
  oldValue?: Prisma.InputJsonValue | null
  newValue?: Prisma.InputJsonValue | null
  changedAt?: Date
  eventType?: string | null
  source?: string | null
  operationId?: string | null
  previousStatus?: string | null
  newStatus?: string | null
  actorDisplayName?: string | null
  actorRole?: string | null
  details?: string | null
}

function newSurveyAuditId(): string {
  // Nest-native id (Prisma uses cuid(); hex token is unique and FK-safe).
  return `c${randomBytes(12).toString("hex")}`
}

function isMissingColumnError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err)
  return /column .* does not exist/i.test(message)
}

async function insertBusinessAudit(
  db: SurveyAuditWriteClient,
  data: SurveyAuditWriteInput,
  id: string,
  changedAt: Date,
  oldValueJson: string | null,
  newValueJson: string | null
) {
  await db.$executeRawUnsafe(
    `INSERT INTO "survey_audits" (
       "id", "surveyId", "action", "oldValue", "newValue", "changedBy", "changedAt",
       "eventType", "source", "operationId", "previousStatus", "newStatus",
       "actorDisplayName", "actorRole", "details"
     ) VALUES (
       $1, $2, $3, $4::jsonb, $5::jsonb, $6, $7,
       $8, $9, $10, $11, $12,
       $13, $14, $15
     )`,
    id,
    data.surveyId,
    data.action,
    oldValueJson,
    newValueJson,
    data.changedBy,
    changedAt,
    data.eventType ?? null,
    data.source ?? null,
    data.operationId ?? null,
    data.previousStatus ?? null,
    data.newStatus ?? null,
    data.actorDisplayName ?? null,
    data.actorRole ?? null,
    data.details ?? null
  )
}

async function insertLegacyAudit(
  db: SurveyAuditWriteClient,
  data: SurveyAuditWriteInput,
  id: string,
  changedAt: Date,
  oldValueJson: string | null,
  newValueJson: string | null
) {
  await db.$executeRawUnsafe(
    `INSERT INTO "survey_audits" ("id", "surveyId", "action", "oldValue", "newValue", "changedBy", "changedAt")
     VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7)`,
    id,
    data.surveyId,
    data.action,
    oldValueJson,
    newValueJson,
    data.changedBy,
    changedAt
  )
}

/**
 * Insert into survey_audits. Prefer the business-audit columns added in
 * 20261231120000. Fall back to the pre-migration column set so QC still
 * works if the API is briefly ahead of migrate. SAVEPOINT keeps the
 * surrounding transaction usable after a missing-column failure.
 */
export async function createSurveyAuditRow(db: SurveyAuditWriteClient, data: SurveyAuditWriteInput) {
  const id = newSurveyAuditId()
  const changedAt = data.changedAt ?? new Date()
  const oldValueJson = data.oldValue === undefined ? null : JSON.stringify(data.oldValue)
  const newValueJson = data.newValue === undefined ? null : JSON.stringify(data.newValue)

  let usedSavepoint = false
  try {
    await db.$executeRawUnsafe("SAVEPOINT survey_audit_write")
    usedSavepoint = true
  } catch {
    usedSavepoint = false
  }

  try {
    await insertBusinessAudit(db, data, id, changedAt, oldValueJson, newValueJson)
    if (usedSavepoint) await db.$executeRawUnsafe("RELEASE SAVEPOINT survey_audit_write")
  } catch (err) {
    if (usedSavepoint) {
      await db.$executeRawUnsafe("ROLLBACK TO SAVEPOINT survey_audit_write")
    }
    if (!isMissingColumnError(err)) throw err
    await insertLegacyAudit(db, data, id, changedAt, oldValueJson, newValueJson)
  }

  return { id }
}

export function actorRoleFromUser(roles: Array<{ isActive: boolean; roleName: string }>): string | null {
  const active = roles.find(role => role.isActive)
  return active?.roleName ?? null
}
