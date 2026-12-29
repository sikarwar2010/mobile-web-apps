import { WithProfile } from "@/features/auth/session/WithProfile"
import { isListFilterId } from "@/features/surveys/lib/list-filters"
import { SurveyListScreen } from "@/features/surveys/screens/SurveyListScreen"
import { useLocalSearchParams, useRouter } from "expo-router"

/** Survey list opened from a total or from one surveyor. */
export default function SurveyListRoute() {
  const router = useRouter()
  const { filter, surveyorId, title } = useLocalSearchParams<{ filter?: string; surveyorId?: string; title?: string }>()
  return (
    <WithProfile>
      {(profile) => (
        <SurveyListScreen
          profile={profile}
          surveyorId={surveyorId || null}
          initialFilter={isListFilterId(filter) ? filter : "all"}
          title={title || "Surveys"}
          onBack={() => router.back()}
        />
      )}
    </WithProfile>
  )
}
