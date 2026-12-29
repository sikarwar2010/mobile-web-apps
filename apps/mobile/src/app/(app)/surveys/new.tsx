import { WithProfile } from "@/features/auth/session/WithProfile"
import { NewSurveyScreen } from "@/features/surveys/screens/NewSurveyScreen"

export default function NewSurveyRoute() {
  return <WithProfile permission="survey:create">{(profile) => <NewSurveyScreen profile={profile} />}</WithProfile>
}
