import type { Prisma } from "@workspace/database"
import type { AuthenticatedUser } from "../common/interfaces/authenticated-user.interface.js"
import { fanOutSurveyNotifications } from "../notifications/notification-fanout.js"
import {
  diffSurveyFields,
  formatChangeSummary,
  mergeFieldChanges,
  parseFieldChanges,
  type FieldChange,
} from "./survey-audit-diff.js"
import { eventTypeForAction, type AuditSource } from "./survey-audit-events.js"
import { actorRoleFromUser, createSurveyAuditRow } from "./survey-audit-write.js"

export const EDIT_SESSION_IDLE_MS = 15 * 60 * 1000

type SessionTx = {
  surveyEditSession: {
    findUnique: (args: { where: { operationId: string } }) => Promise<{
      id: string
      surveyId: string
      actorId: string
      operationId: string
      source: string
      changedFields: Prisma.JsonValue
      completedAt: Date | null
      lastActivityAt: Date
    } | null>
    findMany: (args: {
      where: { surveyId: string; actorId?: string; completedAt: null; lastActivityAt?: { lt: Date } }
    }) => Promise<
      Array<{
        id: string
        surveyId: string
        actorId: string
        operationId: string
        source: string
        changedFields: Prisma.JsonValue
        completedAt: Date | null
      }>
    >
    create: (args: {
      data: {
        surveyId: string
        actorId: string
        operationId: string
        source: string
        changedFields: Prisma.InputJsonValue
      }
    }) => Promise<unknown>
    update: (args: {
      where: { id: string }
      data: { changedFields?: Prisma.InputJsonValue; lastActivityAt?: Date; completedAt?: Date | null }
    }) => Promise<unknown>
  }
  surveyAudit: {
    findFirst: (args: {
      where: { surveyId: string; operationId: string }
      select: { id: true }
    }) => Promise<{ id: string } | null>
  }
  $executeRawUnsafe: (query: string, ...values: unknown[]) => Promise<number>
  survey: NotificationSurveyClient["survey"]
  userTenantRole: NotificationSurveyClient["userTenantRole"]
  notification: NotificationSurveyClient["notification"]
}

type NotificationSurveyClient = Parameters<typeof fanOutSurveyNotifications>[0]

export function resolveAuditSource(raw: unknown, fallback: AuditSource): AuditSource {
  if (raw === "MOBILE" || raw === "WEB" || raw === "IMPORT" || raw === "SYSTEM") return raw
  return fallback
}

export async function recordEditSessionDiff(
  tx: SessionTx,
  input: {
    surveyId: string
    actorId: string
    operationId: string
    source: AuditSource
    previous: Record<string, unknown>
    patch: Record<string, unknown>
  }
): Promise<FieldChange[]> {
  const incoming = diffSurveyFields(input.previous, input.patch)
  const existing = await tx.surveyEditSession.findUnique({ where: { operationId: input.operationId } })
  if (existing?.completedAt) {
    return parseFieldChanges(existing.changedFields)
  }
  if (existing) {
    const merged = mergeFieldChanges(parseFieldChanges(existing.changedFields), incoming)
    await tx.surveyEditSession.update({
      where: { id: existing.id },
      data: { changedFields: merged as unknown as Prisma.InputJsonValue, lastActivityAt: new Date() },
    })
    return merged
  }
  await tx.surveyEditSession.create({
    data: {
      surveyId: input.surveyId,
      actorId: input.actorId,
      operationId: input.operationId,
      source: input.source,
      changedFields: incoming as unknown as Prisma.InputJsonValue,
    },
  })
  return incoming
}

export async function recordRentalSessionChange(
  tx: SessionTx,
  input: {
    surveyId: string
    actorId: string
    operationId: string | null
    source: AuditSource
    summary: FieldChange
  }
): Promise<void> {
  if (!input.operationId) return
  await recordEditSessionDiff(tx, {
    surveyId: input.surveyId,
    actorId: input.actorId,
    operationId: input.operationId,
    source: input.source,
    previous: { [input.summary.field]: input.summary.from },
    patch: { [input.summary.field]: input.summary.to },
  })
}

export async function completeEditSession(
  tx: SessionTx,
  input: {
    surveyId: string
    operationId: string
    user: AuthenticatedUser
    source?: AuditSource
    surveyStatus: string
  }
): Promise<{ written: boolean; auditId: string | null }> {
  const existingAudit = await tx.surveyAudit.findFirst({
    where: { surveyId: input.surveyId, operationId: input.operationId },
    select: { id: true },
  })
  if (existingAudit) return { written: false, auditId: existingAudit.id }

  const session = await tx.surveyEditSession.findUnique({ where: { operationId: input.operationId } })
  if (!session || session.surveyId !== input.surveyId) {
    return { written: false, auditId: null }
  }
  if (session.completedAt) {
    return { written: false, auditId: null }
  }

  const changes = parseFieldChanges(session.changedFields)
  await tx.surveyEditSession.update({
    where: { id: session.id },
    data: { completedAt: new Date() },
  })
  if (changes.length === 0) return { written: false, auditId: null }

  const eventType = eventTypeForAction("SURVEY_UPDATED")
  const audit = await createSurveyAuditRow(tx, {
    surveyId: input.surveyId,
    action: "SURVEY_UPDATED",
    eventType,
    source: input.source ?? session.source,
    operationId: input.operationId,
    previousStatus: input.surveyStatus,
    newStatus: input.surveyStatus,
    changedBy: input.user.id,
    actorDisplayName: input.user.fullName,
    actorRole: actorRoleFromUser(input.user.tenantRoles),
    details: formatChangeSummary(changes),
    oldValue: Object.fromEntries(changes.map(change => [change.field, change.from])) as Prisma.InputJsonValue,
    newValue: Object.fromEntries(changes.map(change => [change.field, change.to])) as Prisma.InputJsonValue,
  })
  return { written: true, auditId: audit.id }
}

export async function completeIdleOrOpenSessions(
  tx: SessionTx,
  input: {
    surveyId: string
    user: AuthenticatedUser
    surveyStatus: string
    exceptOperationId?: string
    idleOnly?: boolean
  }
): Promise<void> {
  const cutoff = new Date(Date.now() - EDIT_SESSION_IDLE_MS)
  const open = await tx.surveyEditSession.findMany({
    where: {
      surveyId: input.surveyId,
      actorId: input.idleOnly ? undefined : input.user.id,
      completedAt: null,
      ...(input.idleOnly ? { lastActivityAt: { lt: cutoff } } : {}),
    },
  })
  for (const session of open) {
    if (input.exceptOperationId && session.operationId === input.exceptOperationId) continue
    if (!input.idleOnly && session.actorId !== input.user.id) continue
    await completeEditSession(tx, {
      surveyId: input.surveyId,
      operationId: session.operationId,
      user: input.user,
      surveyStatus: input.surveyStatus,
    })
  }
}

export async function writeBusinessAuditAndNotify(
  tx: SessionTx,
  input: {
    surveyId: string
    action: string
    user: AuthenticatedUser
    source?: AuditSource
    previousStatus?: string | null
    newStatus?: string | null
    oldValue?: Prisma.InputJsonValue | null
    newValue?: Prisma.InputJsonValue | null
    details?: string | null
    operationId?: string | null
    remarks?: string | null
  }
): Promise<string> {
  const eventType = eventTypeForAction(input.action, input.previousStatus)
  const audit = await createSurveyAuditRow(tx, {
    surveyId: input.surveyId,
    action: input.action,
    changedBy: input.user.id,
    oldValue: input.oldValue,
    newValue: input.newValue,
    eventType,
    source: input.source ?? "SYSTEM",
    operationId: input.operationId ?? null,
    previousStatus: input.previousStatus ?? null,
    newStatus: input.newStatus ?? null,
    actorDisplayName: input.user.fullName,
    actorRole: actorRoleFromUser(input.user.tenantRoles),
    details: input.details ?? input.remarks ?? null,
  })
  await fanOutSurveyNotifications(tx, {
    surveyId: input.surveyId,
    action: input.action,
    eventType,
    eventId: audit.id,
    actorId: input.user.id,
    remarks: input.remarks,
  })
  return audit.id
}
