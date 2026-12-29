import type { SurveyStatus } from "@/features/surveys/types"
import { apiGet, toQuery } from "./client"

export type SurveyNotification = {
  id: string
  type: "SUBMITTED" | "APPROVED" | "REJECTED" | "REOPENED" | "SURVEY_ASSIGNED" | "STATUS_IN_PROGRESS"
  message: string
  surveyId: string
  propertyId: string
  surveyStatus: SurveyStatus
  changedBy: { id: string; fullName: string } | null
  changedAt: string
  isOwnSurvey: boolean
}

export type PageResult<T> = {
  items: T[]
  meta: { total: number; page: number; limit: number; totalPages: number }
}

export function listNotifications(page: number, limit = 20): Promise<PageResult<SurveyNotification>> {
  return apiGet(`/notifications${toQuery({ page, limit })}`)
}
