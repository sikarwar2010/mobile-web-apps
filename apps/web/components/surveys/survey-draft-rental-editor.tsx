"use client"

import { QcRentalEditor } from "@/components/qc/qc-rental-editor"
import { useSurveyMutations } from "@/hooks/use-api"
import { apiDelete, apiPatch, apiPost, getApiErrorMessage } from "@/lib/api/client"
import { completeWebEditSession, webEditSessionPatch } from "@/lib/complete-edit-session"
import { useI18n } from "@/lib/i18n/i18n-provider"
import type { QcSurveyRentalEditable, SurveyDetails } from "@/lib/api/types"
import { useQueryClient } from "@tanstack/react-query"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@workspace/ui/components/select"
import {
  OCCUPANCY_STATUS_LABELS,
  OCCUPANCY_STATUSES,
  occupancyShowsTenants,
  type OccupancyStatus,
} from "@workspace/validation"
import { useState } from "react"
import { toast } from "sonner"

const EDITABLE_STATUSES = new Set(["DRAFT", "IN_PROGRESS", "REOPENED"])

export function SurveyDraftRentalEditor({ survey }: { survey: SurveyDetails }) {
  const { update } = useSurveyMutations()
  const queryClient = useQueryClient()
  const [saving, setSaving] = useState(false)
  const occupancy = (survey.occupancyStatus ?? "NOT_RECORDED") as OccupancyStatus
  const { t } = useI18n()
  const canEdit = EDITABLE_STATUSES.has(survey.surveyStatus)

  if (!canEdit) return null

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["surveys", "details", survey.propertyId] })
    await queryClient.invalidateQueries({ queryKey: ["surveys"] })
  }

  const saveOccupancy = async (occupancyStatus: OccupancyStatus) => {
    setSaving(true)
    try {
      await update.mutateAsync({ id: survey.id, body: { occupancyStatus, ...webEditSessionPatch(survey.id) } })
      await completeWebEditSession(survey.id)
      await refresh()
    } catch (error) {
      toast.error(getApiErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const saveRentals = async (next: QcSurveyRentalEditable[]) => {
    setSaving(true)
    try {
      const session = webEditSessionPatch(survey.id)
      const previous = survey.rentals ?? []
      const nextIds = new Set(next.map((row) => row.id).filter((id): id is string => Boolean(id)))
      for (const row of previous) {
        if (!nextIds.has(row.id))
          await apiDelete(`/survey-rentals/${row.id}?operationId=${encodeURIComponent(session.operationId)}`)
      }
      for (const row of next) {
        const body = {
          tenantName: row.tenantName,
          monthlyRent: row.monthlyRent,
          rentedPortion: row.rentedPortion,
          floorId: row.floorId,
          tenantMobile: row.tenantMobile,
          tenancyStartDate: row.tenancyStartDate,
          remarks: row.remarks,
          operationId: session.operationId,
        }
        if (row.id) await apiPatch(`/survey-rentals/${row.id}`, body)
        else await apiPost("/survey-rentals", { surveyId: survey.id, ...body })
      }
      await completeWebEditSession(survey.id)
      await refresh()
    } catch (error) {
      toast.error(getApiErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mt-4 space-y-3">
      <Select
        value={occupancy}
        disabled={saving}
        onValueChange={(value) => void saveOccupancy(value as OccupancyStatus)}
      >
        <SelectTrigger aria-label={t("Occupancy status")}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {OCCUPANCY_STATUSES.map((status) => (
            <SelectItem key={status} value={status}>
              {t(OCCUPANCY_STATUS_LABELS[status])}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {occupancyShowsTenants(occupancy) ? (
        <QcRentalEditor
          editMode={!saving}
          rentals={(survey.rentals ?? []).map((row) => ({ ...row }))}
          floors={survey.floors
            .filter((floor): floor is typeof floor & { id: string; floorPosition: string } =>
              Boolean(floor.id && floor.floorPosition)
            )
            .map((floor) => ({ id: floor.id, floorPosition: floor.floorPosition }))}
          onChange={(rentals) => void saveRentals(rentals)}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          {t("Tenant details stay hidden until the property is fully or partially rented.")}
        </p>
      )}
    </div>
  )
}
