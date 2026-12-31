"use client"

import { EmptyState } from "@/components/shared/page-elements"
import { SurveyViewContent } from "@/components/surveys/survey-view-content"
import { SurveyViewSkeleton } from "@/components/surveys/survey-view-skeleton"
import { useSurveyAuditHistory, useSurveyDetails } from "@/hooks/use-api"
import { getApiErrorMessage } from "@/lib/api/client"
import { useAuthStore } from "@/stores/app-store"
import { useState } from "react"

/**
 * Pro Max read-only Survey View page composition.
 * Next.js route: `app/(dashboard)/surveys/[id]/page.tsx`
 */
export function SurveyViewPage({ propertyId }: { propertyId: string }) {
  const hasPermission = useAuthStore((s) => s.hasPermission)
  const canView = hasPermission("survey:view")
  const [auditPage, setAuditPage] = useState(1)
  const [auditEventType, setAuditEventType] = useState("")

  const detailsQuery = useSurveyDetails(propertyId, Boolean(canView))
  const auditQuery = useSurveyAuditHistory(
    propertyId,
    Boolean(canView) && Boolean(propertyId),
    auditPage,
    auditEventType
  )

  if (!canView) {
    return (
      <EmptyState title="Survey unavailable" description="You do not have permission to view this survey record." />
    )
  }

  if (detailsQuery.isLoading) {
    return <SurveyViewSkeleton />
  }

  if (detailsQuery.isError || !detailsQuery.data) {
    return (
      <EmptyState
        title="Survey not found"
        description="This survey may be outside your tenant scope or the identifier is invalid."
      />
    )
  }

  return (
    <SurveyViewContent
      survey={detailsQuery.data}
      audits={auditQuery.data?.items ?? []}
      auditStatus={auditQuery.isLoading ? "loading" : auditQuery.isError ? "error" : "success"}
      auditErrorMessage={auditQuery.isError ? getApiErrorMessage(auditQuery.error) : null}
      auditEventType={auditEventType}
      auditPage={auditPage}
      auditTotalPages={auditQuery.data?.meta.totalPages ?? 1}
      onAuditEventTypeChange={(value) => {
        setAuditEventType(value)
        setAuditPage(1)
      }}
      onAuditPageChange={setAuditPage}
    />
  )
}
