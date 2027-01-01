import { ListRow, type IconName } from "@/components/ui"
import { formatDateTime } from "@/lib/format-date"
import { useI18n } from "@/lib/i18n"
import { markNotificationRead, type SurveyNotification } from "@/services/api/notifications"
import { useQueryClient } from "@tanstack/react-query"
import { useRouter } from "expo-router"

const KIND: Record<string, { title: string; icon: IconName }> = {
  SUBMITTED: { title: "Submitted for review", icon: "send" },
  SURVEY_SUBMITTED: { title: "Submitted for review", icon: "send" },
  SURVEY_RESUBMITTED: { title: "Submitted for review", icon: "send" },
  APPROVED: { title: "Approved", icon: "check-circle" },
  SURVEY_APPROVED: { title: "Approved", icon: "check-circle" },
  REJECTED: { title: "Returned for correction", icon: "assignment-return" },
  SURVEY_REJECTED: { title: "Returned for correction", icon: "assignment-return" },
  REOPENED: { title: "Correction started", icon: "edit" },
  SURVEY_REOPENED: { title: "Correction started", icon: "edit" },
  SURVEY_ASSIGNED: { title: "Survey assigned", icon: "person-add" },
  STATUS_IN_PROGRESS: { title: "Survey in progress", icon: "edit-note" },
  SURVEY_IMPORTED: { title: "Survey imported", icon: "info" },
  IMPORT_FAILED: { title: "Import failed", icon: "info" },
  QC_REVIEWED: { title: "QC reviewed", icon: "fact-check" },
}

export function NotificationRow({ item }: { item: SurveyNotification }) {
  const { t } = useI18n()
  const router = useRouter()
  const queryClient = useQueryClient()
  const kind = KIND[item.type]
  const property = item.propertyId?.startsWith("TEMP-") ? t("Property ID pending") : item.propertyId
  return (
    <ListRow
      title={kind ? t(kind.title) : item.message}
      icon={kind?.icon ?? "info"}
      subtitle={property || item.message}
      meta={[item.isRead ? t("Read") : t("Mark as read"), formatDateTime(item.changedAt)].filter(Boolean).join(" · ")}
      onPress={() => {
        if (!item.isRead) {
          markNotificationRead(item.id).then(
            () => void queryClient.invalidateQueries({ queryKey: ["notifications"] }),
            // The row stays unread and the next tap tries again.
            () => undefined
          )
        }
        if (item.surveyId) router.push({ pathname: "/(app)/surveys/[id]", params: { id: item.surveyId } })
      }}
    />
  )
}
