import { WithProfile } from "@/features/auth/session/WithProfile"
import { isListFilterId } from "@/features/surveys/lib/list-filters"
import { SurveyListScreen } from "@/features/surveys/screens/SurveyListScreen"
import { useLocalSearchParams } from "expo-router"

export default function ReviewsRoute() {
  const { filter, at } = useLocalSearchParams<{ filter?: string; at?: string }>()
  return (
    <WithProfile>
      {(profile) => (
        <SurveyListScreen
          key={at ?? "tab"}
          profile={profile}
          surveyorId={null}
          initialFilter={isListFilterId(filter) ? filter : "underQc"}
          title="Reviews"
        />
      )}
    </WithProfile>
  )
}
