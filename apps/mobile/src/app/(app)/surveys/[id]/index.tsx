import { WithProfile } from "@/features/auth/session/WithProfile"
import { SurveyDetailScreen } from "@/features/surveys/screens/SurveyDetailScreen"
import { useLocalSearchParams } from "expo-router"

export default function SurveyDetailRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <WithProfile>{(profile) => <SurveyDetailScreen key={id} surveyId={id} profile={profile} />}</WithProfile>
}
