import type { Prisma } from "@workspace/database"
import { randomBytes } from "node:crypto"

export const NOTIFICATION_EVENT_TYPES = [
  "SURVEY_SUBMITTED",
  "SURVEY_RESUBMITTED",
  "SURVEY_REJECTED",
  "SURVEY_APPROVED",
  "SURVEY_REOPENED",
  "SURVEY_ASSIGNED",
  "SURVEY_IMPORTED",
  "IMPORT_FAILED",
  "QC_REVIEWED",
] as const

export type NotificationEventType = (typeof NOTIFICATION_EVENT_TYPES)[number]

type NotificationWriteClient = {
  survey: {
    findFirst: (args: {
      where: { id: string; deletedAt: null }
      select: {
        id: true
        propertyId: true
        createdById: true
        assignedToId: true
        stateId: true
        districtId: true
        ulbId: true
        wardId: true
      }
    }) => Promise<{
      id: string
      propertyId: string
      createdById: string
      assignedToId: string | null
      stateId: string
      districtId: string
      ulbId: string
      wardId: string
    } | null>
  }
  userTenantRole: {
    findMany: (args: {
      where: Prisma.UserTenantRoleWhereInput
      select: {
        userId: true
        stateId: true
        districtId: true
        ulbId: true
        wardId: true
        role: { select: { name: true } }
      }
    }) => Promise<
      Array<{
        userId: string
        stateId: string | null
        districtId: string | null
        ulbId: string | null
        wardId: string | null
        role: { name: string }
      }>
    >
  }
  notification: {
    createMany: (args: {
      data: Array<{
        id: string
        userId: string
        type: string
        surveyId: string | null
        message: string
        eventId: string
      }>
      skipDuplicates: boolean
    }) => Promise<{ count: number }>
  }
}

function newNotificationId(): string {
  return `n${randomBytes(12).toString("hex")}`
}

function assignmentCoversSurvey(
  role: {
    stateId: string | null
    districtId: string | null
    ulbId: string | null
    wardId: string | null
    role: { name: string }
  },
  survey: { stateId: string; districtId: string; ulbId: string; wardId: string }
): boolean {
  if (role.role.name === "ADMIN" && !role.stateId && !role.districtId && !role.ulbId && !role.wardId) return true
  if (role.wardId) return role.wardId === survey.wardId
  if (role.ulbId) return role.ulbId === survey.ulbId
  if (role.districtId) return role.districtId === survey.districtId
  if (role.stateId) return role.stateId === survey.stateId
  return false
}

function messageFor(type: string, propertyId: string, extra?: string | null): string {
  switch (type) {
    case "SURVEY_SUBMITTED":
      return `Survey ${propertyId} was submitted for review`
    case "SURVEY_RESUBMITTED":
      return `Survey ${propertyId} was resubmitted for review`
    case "SURVEY_REJECTED":
      return extra ? `Survey ${propertyId} was rejected: ${extra}` : `Survey ${propertyId} was rejected`
    case "SURVEY_APPROVED":
      return `Survey ${propertyId} was approved`
    case "SURVEY_REOPENED":
      return `Survey ${propertyId} was reopened for corrections`
    case "SURVEY_ASSIGNED":
      return `Survey ${propertyId} was assigned`
    case "SURVEY_IMPORTED":
      return `Survey ${propertyId} was imported`
    case "IMPORT_FAILED":
      return extra ?? "Excel import failed"
    case "QC_REVIEWED":
      return `Survey ${propertyId} was reviewed by QC`
    default:
      return `Survey ${propertyId} was updated`
  }
}

function notificationTypeForAction(action: string, eventType?: string | null): NotificationEventType | null {
  const key = eventType ?? action
  if (key === "SUBMITTED" || key === "SURVEY_SUBMITTED") return "SURVEY_SUBMITTED"
  if (key === "SURVEY_RESUBMITTED") return "SURVEY_RESUBMITTED"
  if (key === "REJECTED" || key === "SURVEY_REJECTED") return "SURVEY_REJECTED"
  if (key === "APPROVED" || key === "SURVEY_APPROVED") return "SURVEY_APPROVED"
  if (key === "REOPENED" || key === "qc.reopened" || key === "SURVEY_REOPENED") return "SURVEY_REOPENED"
  if (key === "SURVEY_ASSIGNED") return "SURVEY_ASSIGNED"
  if (key === "IMPORTED" || key === "SURVEY_IMPORTED") return "SURVEY_IMPORTED"
  if (key === "survey.qc_corrected" || key === "QC_REVIEWED") return "QC_REVIEWED"
  return null
}

/**
 * Persist inbox rows for a committed business event. Unique (userId, eventId)
 * makes retries and duplicate worker deliveries safe.
 */
export async function fanOutSurveyNotifications(
  db: NotificationWriteClient,
  input: {
    surveyId: string
    action: string
    eventType?: string | null
    eventId: string
    actorId: string
    remarks?: string | null
  }
): Promise<void> {
  const type = notificationTypeForAction(input.action, input.eventType)
  if (!type) return

  const survey = await db.survey.findFirst({
    where: { id: input.surveyId, deletedAt: null },
    select: {
      id: true,
      propertyId: true,
      createdById: true,
      assignedToId: true,
      stateId: true,
      districtId: true,
      ulbId: true,
      wardId: true,
    },
  })
  if (!survey) return

  const recipientIds = new Set<string>()
  if (survey.createdById !== input.actorId) recipientIds.add(survey.createdById)
  if (survey.assignedToId && survey.assignedToId !== input.actorId) recipientIds.add(survey.assignedToId)

  if (type === "SURVEY_SUBMITTED" || type === "SURVEY_RESUBMITTED") {
    const reviewers = await db.userTenantRole.findMany({
      where: {
        isActive: true,
        role: { name: { in: ["QC_SUPERVISOR", "ADMIN", "FIELD_SUPERVISOR"] } },
      },
      select: {
        userId: true,
        stateId: true,
        districtId: true,
        ulbId: true,
        wardId: true,
        role: { select: { name: true } },
      },
    })
    for (const assignment of reviewers) {
      if (assignment.userId === input.actorId) continue
      if (assignmentCoversSurvey(assignment, survey)) recipientIds.add(assignment.userId)
    }
  }

  if (recipientIds.size === 0) return

  const message = messageFor(type, survey.propertyId, input.remarks)
  await db.notification.createMany({
    data: [...recipientIds].map(userId => ({
      id: newNotificationId(),
      userId,
      type,
      surveyId: survey.id,
      message,
      eventId: input.eventId,
    })),
    skipDuplicates: true,
  })
}

export async function fanOutImportNotification(
  db: Pick<NotificationWriteClient, "notification">,
  input: { userId: string; eventId: string; type: "SURVEY_IMPORTED" | "IMPORT_FAILED"; message: string }
): Promise<void> {
  await db.notification.createMany({
    data: [
      {
        id: newNotificationId(),
        userId: input.userId,
        type: input.type,
        surveyId: null,
        message: input.message,
        eventId: input.eventId,
      },
    ],
    skipDuplicates: true,
  })
}
