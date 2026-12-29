import { WithProfile } from "@/features/auth/session/WithProfile"
import { isStepId } from "@/features/surveys/lib/requirements"
import { SurveyWizard } from "@/features/surveys/screens/SurveyWizard"
import { useLocalSearchParams } from "expo-router"

export default function SurveyFormRoute() {
  const { id, step } = useLocalSearchParams<{ id: string; step?: string }>()
  return (
    <WithProfile>
      {(profile) => (
        <SurveyWizard key={id} surveyId={id} profile={profile} initialStep={step && isStepId(step) ? step : null} />
      )}
    </WithProfile>
  )
}
