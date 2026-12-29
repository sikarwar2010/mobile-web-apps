import { ListRow, type IconName } from "@/components/ui"
import { formatDateTime } from "@/lib/format-date"
import { useI18n } from "@/lib/i18n"
import type { SurveyNotification } from "@/services/api/notifications"
import { useRouter } from "expo-router"

const KIND: Record<SurveyNotification["type"], { title: string; icon: IconName }> = {
  SUBMITTED: { title: "Submitted for review", icon: "send" },
  APPROVED: { title: "Approved", icon: "check-circle" },
  REJECTED: { title: "Returned for correction", icon: "assignment-return" },
  REOPENED: { title: "Correction started", icon: "edit" },
  SURVEY_ASSIGNED: { title: "Survey assigned", icon: "person-add" },
  STATUS_IN_PROGRESS: { title: "Survey in progress", icon: "edit-note" },
}

export function NotificationRow({ item }: { item: SurveyNotification }) {
  const { t } = useI18n()
  const router = useRouter()
  const kind = KIND[item.type]
  const property = item.propertyId.startsWith("TEMP-") ? t("Property ID pending") : item.propertyId
  return (
    <ListRow
      title={kind ? t(kind.title) : item.message}
      icon={kind?.icon ?? "info"}
      subtitle={property}
      meta={[item.changedBy?.fullName, formatDateTime(item.changedAt)].filter(Boolean).join(" · ")}
      onPress={() => router.push({ pathname: "/(app)/surveys/[id]", params: { id: item.surveyId } })}
    />
  )
}
