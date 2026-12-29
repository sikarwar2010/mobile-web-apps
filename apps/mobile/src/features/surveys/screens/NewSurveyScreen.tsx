import { AppHeader, Button, DetailRow, ListGroup, Notice, Screen, StatusView } from "@/components/ui"
import { useOnline } from "@/lib/network/NetworkProvider"
import { getApiErrorMessage, isApiClientError, isRetryableNetworkError } from "@/services/api/client"
import { createSurvey, getSurveyRecord } from "@/services/api/surveys"
import { colors, spacing } from "@/theme"
import type { AuthenticatedProfile } from "@/types/user"
import { padUlbCode } from "@workspace/validation"
import { randomUUID } from "expo-crypto"
import { useRouter } from "expo-router"
import { useMemo, useRef, useState } from "react"
import { ScrollView, StyleSheet, View } from "react-native"
import { useInvalidateSurveyLists } from "../hooks/queries"
import { surveyAssignments, temporaryPropertyId, type SurveyAssignment } from "../lib/assignments"
import { defaultAssessmentYear } from "../lib/labels"
import { previewPropertyIdStart } from "../lib/property-identity"
import { buildLocalRecord } from "../offline/local-survey"
import { emptyEntry, type CreateSurveyBody } from "../offline/outbox"
import { useSync } from "../offline/SyncProvider"
import { newRowId } from "../offline/use-child-writes"
import { ASSESSMENT_YEARS, type AssessmentYear } from "../types"
import { EnumSelect, SurveySelect } from "../ui/SurveySelect"
import { WardField } from "../ui/ward-field"

type WardChoice = { id: string; wardNumber: string; wardName: string; kind?: string | null }

/** The ward that comes with a ward-level assignment. */
function assignedWard(profile: AuthenticatedProfile, assignment: SurveyAssignment | null): WardChoice | null {
  if (!assignment?.wardId) return null
  const ward = profile.tenantRoles?.find((role) => role.wardId === assignment.wardId)?.ward
  return {
    id: assignment.wardId,
    wardNumber: ward?.wardNumber ?? assignment.wardNumber ?? "",
    wardName: ward?.wardName ?? "",
  }
}

export function NewSurveyScreen({ profile }: { profile: AuthenticatedProfile }) {
  const router = useRouter()
  const online = useOnline()
  const { store } = useSync()
  const invalidateLists = useInvalidateSurveyLists()
  const assignments = useMemo(() => surveyAssignments(profile), [profile])
  const [assignment, setAssignment] = useState<SurveyAssignment | null>(
    assignments.length === 1 ? assignments[0]! : null
  )
  const [pickedWard, setPickedWard] = useState<WardChoice | null>(null)
  const [year, setYear] = useState<AssessmentYear>(defaultAssessmentYear(ASSESSMENT_YEARS))
  const [showErrors, setShowErrors] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const lockRef = useRef(false)
  const attemptRef = useRef<{ key: string; propertyId: string } | null>(null)
  const ward = assignedWard(profile, assignment) ?? pickedWard
  const preview = previewPropertyIdStart({ ulbCode: assignment?.ulbCode, wardNo: ward?.wardNumber })

  const openForm = (id: string) =>
    router.replace({ pathname: "/(app)/surveys/[id]/edit", params: { id, step: "property" } })

  const createOnDevice = async (body: CreateSurveyBody, area: SurveyAssignment, chosen: WardChoice) => {
    const id = newRowId()
    const district = profile.tenantRoles?.find((role) => role.districtId === body.districtId)?.district
    const record = buildLocalRecord({
      id,
      body,
      userId: profile.id,
      fullName: profile.fullName,
      ulbName: area.ulbName,
      ulbCode: area.ulbCode,
      districtName: district?.name ?? null,
      ward: chosen,
      now: new Date().toISOString(),
    })
    await store.save({ ...emptyEntry(id), local: { create: body, record } })
    openForm(id)
  }

  const create = async () => {
    if (!assignment || !ward) {
      setShowErrors(true)
      return
    }
    if (lockRef.current) return
    lockRef.current = true
    setBusy(true)
    setError(null)
    // Reuse one temporary property ID per ward + year across retries. If a previous attempt timed out
    // after the server saved it, the retry hits the (ulb, propertyId, year) unique index (409) and we open
    // that draft instead of creating a second orphan survey.
    const key = `${assignment.ulbId}|${ward.id}|${year}`
    if (attemptRef.current?.key !== key) attemptRef.current = { key, propertyId: temporaryPropertyId(randomUUID()) }
    const body: CreateSurveyBody = {
      stateId: assignment.stateId,
      districtId: assignment.districtId,
      ulbId: assignment.ulbId,
      wardId: ward.id,
      propertyId: attemptRef.current.propertyId,
      assessmentYear: year,
    }
    try {
      if (!online) {
        await createOnDevice(body, assignment, ward)
        return
      }
      let id: string
      try {
        id = (await createSurvey(body)).id
      } catch (e) {
        if (isRetryableNetworkError(e)) {
          // The server did not answer. Sync sends the same property ID, so a survey it did save is found again.
          await createOnDevice(body, assignment, ward)
          return
        }
        if (!isApiClientError(e) || e.statusCode !== 409) throw e
        id = (await getSurveyRecord(body.propertyId)).id
      }
      invalidateLists()
      openForm(id)
    } catch (e) {
      setError(getApiErrorMessage(e, "Could not start the survey. Try again."))
    } finally {
      lockRef.current = false
      setBusy(false)
    }
  }

  if (assignments.length === 0) {
    return (
      <Screen padded={false}>
        <AppHeader title="New survey" onBack={() => router.back()} />
        <StatusView
          variant="empty"
          icon="location-off"
          title="No ward assigned"
          description="Ask your administrator to assign you a district, ULB and ward before starting surveys."
        />
      </Screen>
    )
  }

  return (
    <Screen padded={false}>
      <AppHeader title="New survey" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {error ? <Notice tone="danger" message={error} /> : null}
        <EnumSelect
          label="Assessment year"
          required
          options={ASSESSMENT_YEARS}
          value={year}
          onChange={(next) => next && setYear(next)}
        />
        {assignments.length > 1 ? (
          <SurveySelect
            label="Assigned area"
            required
            options={assignments.map((item) => ({
              value: item.key,
              label: item.wardLabel ? `${item.ulbName} · ${item.wardLabel}` : item.ulbName,
            }))}
            value={assignment?.key ?? null}
            error={showErrors && !assignment ? "Required" : undefined}
            onChange={(next) => {
              setAssignment(assignments.find((item) => item.key === next) ?? null)
              setPickedWard(null)
            }}
          />
        ) : null}
        {assignment && assignment.wardId === null ? (
          <WardField
            ulbId={assignment.ulbId}
            value={pickedWard?.id ?? null}
            error={showErrors && !pickedWard ? "Required" : undefined}
            onChange={setPickedWard}
          />
        ) : null}
        {assignment ? (
          <ListGroup>
            <DetailRow label="City / Town (ULB)" value={assignment.ulbName} />
            <DetailRow label="ULB code" value={padUlbCode((assignment.ulbCode ?? "").trim())} />
            {assignment.wardId ? <DetailRow label="Ward" value={assignment.wardLabel} /> : null}
            <DetailRow label="Property ID starts with" value={preview} />
          </ListGroup>
        ) : null}
      </ScrollView>
      <View style={styles.footer}>
        <Button title="Start survey" loading={busy} onPress={() => void create()} />
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  body: { padding: spacing.lg, gap: spacing.lg },
  footer: {
    padding: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
})
