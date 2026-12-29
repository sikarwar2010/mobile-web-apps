import { WithProfile } from "@/features/auth/session/WithProfile"
import { SupervisorHome } from "@/features/surveys/screens/SupervisorHome"
import { SurveyorHome } from "@/features/surveys/screens/SurveyorHome"
import { primaryRoleName } from "@/types/user"
import { useLocalSearchParams } from "expo-router"

export default function SurveyHomeRoute() {
  const { submitted, queued } = useLocalSearchParams<{ submitted?: string; queued?: string }>()
  return (
    <WithProfile>
      {(profile) =>
        primaryRoleName(profile) === "SURVEYOR" ? (
          <SurveyorHome profile={profile} submittedId={submitted || null} queuedId={queued || null} />
        ) : (
          <SupervisorHome profile={profile} />
        )
      }
    </WithProfile>
  )
}
