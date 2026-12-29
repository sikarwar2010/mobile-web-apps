import { WithProfile } from "@/features/auth/session/WithProfile"
import { ReturnSurveyScreen } from "@/features/surveys/screens/ReturnSurveyScreen"
import { useLocalSearchParams } from "expo-router"

export default function ReturnSurveyRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <WithProfile permission="survey:reject">{() => <ReturnSurveyScreen surveyId={id} />}</WithProfile>
}
