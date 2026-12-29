import type { AuthenticatedProfile } from "@/types/user"
import { useRouter } from "expo-router"
import { useCallback } from "react"
import { isFieldEditable } from "../lib/lifecycle"
import type { SurveyRecord } from "../types"

/** A surveyor's own open survey goes straight to the form. Everything else opens the read-only details. */
export function useOpenSurvey(profile: AuthenticatedProfile) {
  const router = useRouter()
  return useCallback(
    (survey: Pick<SurveyRecord, "id" | "surveyStatus" | "createdById" | "assignedToId">) => {
      const mine = survey.createdById === profile.id || survey.assignedToId === profile.id
      if (mine && isFieldEditable(survey.surveyStatus)) {
        router.push({ pathname: "/(app)/surveys/[id]/edit", params: { id: survey.id } })
      } else {
        router.push({ pathname: "/(app)/surveys/[id]", params: { id: survey.id } })
      }
    },
    [profile.id, router]
  )
}
