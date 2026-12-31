import { Button, ConfirmSheet, IconButton, Notice, Section, Text, cardStyle } from "@/components/ui"
import { useI18n } from "@/lib/i18n"
import { getApiErrorMessage } from "@/services/api/client"
import { spacing } from "@/theme"
import {
  OCCUPANCY_STATUSES,
  monthlyRentError,
  occupancyShowsTenants,
  summarizeRecordedRents,
  tenantNameError,
  type OccupancyStatus,
} from "@workspace/validation"
import { useState } from "react"
import { StyleSheet, View } from "react-native"
import { digitsOnly, phoneError } from "../lib/field-format"
import type { RentalBody } from "../offline/outbox"
import { useSync } from "../offline/SyncProvider"
import { newRowId, useChildWrites } from "../offline/use-child-writes"
import type { OccupancyStatus as SurveyOccupancyStatus, SurveyFloor, SurveyPatch, SurveyRental } from "../types"
import { BoundTextField, FieldStack } from "./primitives"
import { SurveySelect } from "./SurveySelect"

type Draft = {
  tenantName: string
  monthlyRent: string
  rentedPortion: string
  floorId: string
  tenantMobile: string
  tenancyStartDate: string
  remarks: string
}

const EMPTY_DRAFT: Draft = {
  tenantName: "",
  monthlyRent: "",
  rentedPortion: "",
  floorId: "",
  tenantMobile: "",
  tenancyStartDate: "",
  remarks: "",
}

function blankToNull(value: string): string | null {
  const trimmed = value.trim()
  return trimmed === "" ? null : trimmed
}

function toWrite(draft: Draft): RentalBody {
  return {
    tenantName: draft.tenantName.trim(),
    monthlyRent: blankToNull(draft.monthlyRent),
    rentedPortion: blankToNull(draft.rentedPortion),
    floorId: blankToNull(draft.floorId),
    tenantMobile: blankToNull(draft.tenantMobile),
    tenancyStartDate: blankToNull(draft.tenancyStartDate),
    remarks: blankToNull(draft.remarks),
  }
}

function draftFromRental(rental: SurveyRental): Draft {
  return {
    tenantName: rental.tenantName,
    monthlyRent: rental.monthlyRent ?? "",
    rentedPortion: rental.rentedPortion ?? "",
    floorId: rental.floorId ?? "",
    tenantMobile: rental.tenantMobile ?? "",
    tenancyStartDate: rental.tenancyStartDate?.slice(0, 10) ?? "",
    remarks: rental.remarks ?? "",
  }
}

function validateDraft(draft: Draft): string | null {
  return (
    tenantNameError(draft.tenantName) ?? monthlyRentError(draft.monthlyRent) ?? phoneError(draft.tenantMobile) ?? null
  )
}

export function RentalEditor({
  surveyId,
  occupancyStatus,
  rentals,
  floors,
  editable,
  setFields,
}: {
  surveyId: string
  occupancyStatus: SurveyOccupancyStatus | null | undefined
  rentals: SurveyRental[]
  floors: SurveyFloor[]
  editable: boolean
  setFields: (patch: SurveyPatch, options?: { immediate?: boolean }) => void
}) {
  const { t } = useI18n()
  const writes = useChildWrites(surveyId)
  const { store } = useSync()
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [removeId, setRemoveId] = useState<string | null>(null)
  const status = (occupancyStatus ?? "NOT_RECORDED") as OccupancyStatus
  const showTenants = occupancyShowsTenants(status)
  const totals = summarizeRecordedRents(rentals.map((row) => row.monthlyRent))
  const floorOptions = floors.map((floor) => ({ value: floor.id, label: floor.floorPosition.replaceAll("_", " ") }))

  const saveDraft = async (id: string | null) => {
    const problem = validateDraft(draft)
    if (problem) {
      setError(t(problem))
      return
    }
    setBusy(true)
    setError(null)
    try {
      const body = toWrite(draft)
      if (id) await writes({ kind: "rental", action: "update", id, body })
      else await writes({ kind: "rental", action: "create", id: newRowId(), body })
      setAdding(false)
      setEditingId(null)
      setDraft(EMPTY_DRAFT)
    } catch (cause) {
      setError(getApiErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FieldStack>
      <Section title="Rental & Occupancy Details">
        <SurveySelect
          label="Occupancy status"
          value={status}
          disabled={!editable}
          placeholder="Not recorded"
          options={OCCUPANCY_STATUSES.map((value) => ({
            value,
            label: t(
              value === "OWNER_OCCUPIED"
                ? "Owner occupied / Not rented"
                : value === "FULLY_RENTED"
                  ? "Fully rented"
                  : value === "PARTIALLY_RENTED"
                    ? "Partially rented"
                    : "Not recorded"
            ),
          }))}
          onChange={(occupancyStatus) =>
            setFields(
              { occupancyStatus: (occupancyStatus ?? "NOT_RECORDED") as SurveyOccupancyStatus },
              { immediate: true }
            )
          }
        />
        {showTenants ? (
          <FieldStack>
            {rentals.map((rental) => (
              <View key={store.rowKey(rental.id)} style={[cardStyle, styles.card]}>
                <Text variant="body">{rental.tenantName}</Text>
                <Text variant="caption" tone="secondary">
                  {rental.monthlyRent ? `₹${rental.monthlyRent}` : t("Not disclosed")}
                  {rental.rentedPortion ? ` · ${rental.rentedPortion}` : ""}
                </Text>
                {editable ? (
                  <View style={styles.row}>
                    <Button
                      title="Edit tenant"
                      variant="secondary"
                      onPress={() => {
                        setEditingId(rental.id)
                        setAdding(false)
                        setDraft(draftFromRental(rental))
                      }}
                    />
                    <IconButton icon="delete-outline" label="Remove tenant" onPress={() => setRemoveId(rental.id)} />
                  </View>
                ) : null}
              </View>
            ))}
            <Text variant="caption" tone="secondary">
              {totals.monthlyTotal
                ? `${totals.partial ? t("Known recorded monthly rent") : t("Total recorded monthly rent")} ₹${totals.monthlyTotal} · ${t("Annualized recorded rent")} ₹${totals.annualizedTotal}`
                : t("No monthly rent amounts recorded.")}
            </Text>
            {editable && (adding || editingId) ? (
              <FieldStack>
                <BoundTextField
                  label="Tenant name"
                  value={draft.tenantName}
                  editable
                  onCommit={(tenantName) => setDraft((current) => ({ ...current, tenantName }))}
                />
                <BoundTextField
                  label="Monthly rent"
                  value={draft.monthlyRent}
                  editable
                  keyboardType="decimal-pad"
                  onCommit={(monthlyRent) => setDraft((current) => ({ ...current, monthlyRent }))}
                />
                <BoundTextField
                  label="Rented portion"
                  value={draft.rentedPortion}
                  editable
                  onCommit={(rentedPortion) => setDraft((current) => ({ ...current, rentedPortion }))}
                />
                <SurveySelect
                  label="Floor or unit reference"
                  value={draft.floorId || null}
                  placeholder="Optional"
                  options={floorOptions}
                  onChange={(floorId) => setDraft((current) => ({ ...current, floorId: floorId ?? "" }))}
                />
                <BoundTextField
                  label="Tenant mobile number"
                  value={draft.tenantMobile}
                  editable
                  keyboardType="phone-pad"
                  onCommit={(tenantMobile) =>
                    setDraft((current) => ({ ...current, tenantMobile: digitsOnly(tenantMobile) }))
                  }
                />
                <BoundTextField
                  label="Tenancy start date"
                  value={draft.tenancyStartDate}
                  editable
                  placeholder="YYYY-MM-DD"
                  onCommit={(tenancyStartDate) => setDraft((current) => ({ ...current, tenancyStartDate }))}
                />
                <BoundTextField
                  label="Rental remarks"
                  value={draft.remarks}
                  editable
                  onCommit={(remarks) => setDraft((current) => ({ ...current, remarks }))}
                />
                {error ? <Notice tone="danger" message={error} /> : null}
                <Button title="Save tenant" loading={busy} onPress={() => void saveDraft(editingId)} />
                <Button
                  title="Cancel"
                  variant="secondary"
                  onPress={() => {
                    setAdding(false)
                    setEditingId(null)
                    setDraft(EMPTY_DRAFT)
                    setError(null)
                  }}
                />
              </FieldStack>
            ) : null}
            {editable && !adding && !editingId ? (
              <Button
                title="Add tenant"
                icon="add"
                variant="secondary"
                onPress={() => {
                  setAdding(true)
                  setDraft(EMPTY_DRAFT)
                }}
              />
            ) : null}
          </FieldStack>
        ) : (
          <Text variant="caption" tone="secondary">
            {t("Tenant details stay hidden until the property is fully or partially rented.")}
          </Text>
        )}
      </Section>
      <ConfirmSheet
        visible={removeId !== null}
        title="Remove tenant"
        message="This tenant record will be removed from the survey."
        confirmLabel="Remove tenant"
        destructive
        onConfirm={() => {
          const id = removeId
          setRemoveId(null)
          if (id) void writes({ kind: "rental", action: "delete", id })
        }}
        onClose={() => setRemoveId(null)}
      />
    </FieldStack>
  )
}

const styles = StyleSheet.create({
  card: { padding: spacing.md, gap: spacing.xs },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
})
