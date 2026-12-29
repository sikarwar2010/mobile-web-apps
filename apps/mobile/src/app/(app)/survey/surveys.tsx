import { WithProfile } from "@/features/auth/session/WithProfile"
import { isListFilterId } from "@/features/surveys/lib/list-filters"
import { SurveyListScreen } from "@/features/surveys/screens/SurveyListScreen"
import { useLocalSearchParams } from "expo-router"

export default function MySurveysRoute() {
  const { filter, at } = useLocalSearchParams<{ filter?: string; at?: string }>()
  return (
    <WithProfile>
      {(profile) => (
        <SurveyListScreen
          key={at ?? "tab"}
          profile={profile}
          surveyorId={profile.id}
          initialFilter={isListFilterId(filter) ? filter : "all"}
          title="My surveys"
        />
      )}
    </WithProfile>
  )
}
