import type { SurveyStatus } from "@/features/surveys/types"
import { apiGet, apiPatch, apiPost, toQuery } from "./client"

export type SurveyNotification = {
  id: string
  type: string
  message: string
  surveyId: string | null
  propertyId: string
  surveyStatus: SurveyStatus | null
  createdAt?: string
  changedAt: string
  readAt?: string | null
  isRead?: boolean
  isOwnSurvey: boolean
}

export type PageResult<T> = {
  items: T[]
  meta: { total: number; page: number; limit: number; totalPages: number }
}

export function listNotifications(
  page: number,
  limit = 20,
  read: "all" | "unread" | "read" = "all"
): Promise<PageResult<SurveyNotification>> {
  return apiGet(`/notifications${toQuery({ page, limit, read })}`)
}

export function getUnreadNotificationCount(): Promise<number> {
  return apiGet("/notifications/unread-count")
}

export function markNotificationRead(id: string): Promise<unknown> {
  return apiPatch(`/notifications/${encodeURIComponent(id)}/read`)
}

export function markAllNotificationsRead(): Promise<unknown> {
  return apiPost("/notifications/read-all")
}
