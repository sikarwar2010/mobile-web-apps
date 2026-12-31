import { Button, ConfirmSheet, Notice, Screen, StatusView, Text } from "@/components/ui"
import { useI18n } from "@/lib/i18n"
import { useOnline } from "@/lib/network/NetworkProvider"
import { getApiErrorMessage } from "@/services/api/client"
import { completeSurveyEditSession, reopenSurvey } from "@/services/api/surveys"
import { clearEditSessionId, peekEditSessionId } from "../lib/edit-session"
import { spacing } from "@/theme"
import type { AuthenticatedProfile } from "@/types/user"
import { useRouter } from "expo-router"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { AppState, BackHandler, ScrollView, StyleSheet, View } from "react-native"
import { useInvalidateSurveyLists, useRecordCache } from "../hooks/queries"
import { useSurveyAutosave } from "../hooks/use-survey-autosave"
import { useSurveyView } from "../hooks/use-survey-view"
import { surveyAssignments } from "../lib/assignments"
import { optionLabel } from "../lib/labels"
import { fieldBucket, isFieldEditable, needsReopenBeforeEdit } from "../lib/lifecycle"
import { nextStepId, overallCompletionPercent, previousStepId, SECTION_BLOCKED_MESSAGE } from "../lib/navigation"
import { flushOwnerEdits } from "../lib/owner-flush"
import { displayPropertyId, propertyIdPreview } from "../lib/property-identity"
import {
  fieldErrorMap,
  HEADER_TITLES,
  mobileFieldRequirements,
  STEP_IDS,
  stepForServerMessage,
  stepForSubmitIssue,
  stepProgress,
  stepRequirements,
  STEP_TITLES,
  type Requirement,
  type StepId,
} from "../lib/requirements"
import { createSingleFlight } from "../lib/single-flight"
import { surveySnapshot } from "../lib/snapshot"
import { hasQueuedWork, isLocalId } from "../offline/outbox"
import { GPS_DETAILS } from "../offline/conflicts"
import { useSync } from "../offline/SyncProvider"
import type { SurveyPatch } from "../types"
import { CorrectionPanel } from "../ui/CorrectionPanel"
import { FieldAnchorProvider, type Anchors } from "../ui/field-anchor"
import { ReviewSection } from "../ui/ReviewSection"
import { BottomActionBar, SurveyHeader } from "../ui/SurveyChrome"
import { SurveyStepBody } from "../ui/SurveyStepBody"

const CONFLICT_LABELS: Partial<Record<keyof SurveyPatch, string>> = {
  wardId: "Ward",
  parcelNumber: "Parcel number",
  unitSubNo: "Unit number",
  sectorNo: "Sector number",
  respondentName: "Name of respondent",
  relationshipWithOwner: "Respondent relationship with owner",
  mobileNumber: "Mobile number",
  houseDoorNo: "House number",
  pinCode: "PIN code",
  isSlum: "Slum classification",
  latitude: "Latitude",
  longitude: "Longitude",
}

function conflictLabel(key: keyof SurveyPatch): string {
  return (
    CONFLICT_LABELS[key] ??
    key
      .replace(/([A-Z])/g, " $1")
      .replace(/^./, (c) => c.toUpperCase())
      .trim()
  )
}

function conflictValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—"
  if (typeof value === "boolean") return value ? "Yes" : "No"
  return /^[A-Z][A-Z0-9_]+$/.test(String(value)) ? optionLabel(String(value)) : String(value)
}

export function SurveyWizard({
  surveyId,
  profile,
  initialStep,
}: {
  surveyId: string
  profile: AuthenticatedProfile
  initialStep: StepId | null
}) {
  const { t } = useI18n()
  const router = useRouter()
  const online = useOnline()
  const cache = useRecordCache()
  const invalidateLists = useInvalidateSurveyLists()
  const { store, syncOne, holdForEditor } = useSync()
  const { record, entry, query, isLocal } = useSurveyView(surveyId)
  const isWorker = record ? record.createdById === profile.id || record.assignedToId === profile.id : false
  const editable = Boolean(record && isWorker && isFieldEditable(record.surveyStatus) && !entry?.submitQueuedAt)
  const canPickWard = useMemo(
    () =>
      Boolean(record) &&
      surveyAssignments(profile).some((item) => item.ulbId === record?.ulbId && item.wardId === null),
    [profile, record]
  )
  const autosave = useSurveyAutosave({ userId: profile.id, record, enabled: editable })
  const [chosenStep, setStep] = useState<StepId | null>(initialStep)
  const [submitting, setSubmitting] = useState(false)
  const [reopening, setReopening] = useState(false)
  const [advancing, setAdvancing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [serverErrors, setServerErrors] = useState<string[]>([])
  const [attempted, setAttempted] = useState<Partial<Record<StepId, boolean>>>({})
  const submitFlight = useRef(createSingleFlight())
  const registering = useRef(false)
  const scrollRef = useRef<ScrollView>(null)
  const contentRef = useRef<View>(null)
  const [anchors] = useState<Anchors>(() => new Map())

  // Background sync leaves this survey alone while the form is open. The form sends its own changes.
  useEffect(() => holdForEditor(surveyId), [holdForEditor, surveyId])

  const snapshot = useMemo(
    () => (record && autosave.fields ? surveySnapshot(record, autosave.fields, entry?.photos ?? []) : null),
    [record, autosave.fields, entry?.photos]
  )
  const latestSnapshot = useRef(snapshot)
  useEffect(() => {
    latestSnapshot.current = snapshot
  }, [snapshot])
  const progress = useMemo(() => (snapshot ? stepProgress(snapshot) : null), [snapshot])
  // A reopened draft continues at its first unfinished step. A returned survey starts with the reviewer's notes.
  if (chosenStep === null && record && progress) {
    const resume = editable && fieldBucket(record.surveyStatus, record.qcStatus) !== "needsCorrection"
    setStep(resume ? (STEP_IDS.find((id) => progress[id].missing.length > 0) ?? "review") : "start")
  }
  const step = chosenStep ?? "start"
  const requirements = useMemo(() => (snapshot ? mobileFieldRequirements(snapshot) : []), [snapshot])
  const showErrors = Boolean(attempted[step])
  const fieldErrors = useMemo(
    () => (snapshot && showErrors ? fieldErrorMap(stepRequirements(snapshot, step)) : {}),
    [snapshot, showErrors, step]
  )

  const { flush, moveTo, retry: retryFields } = autosave
  const saveAll = useCallback(async () => {
    await flushOwnerEdits()
    return flush()
  }, [flush])

  // Background sync skips the open form, so the form restarts its own queue when the connection returns.
  const wasOnline = useRef(online)
  useEffect(() => {
    const regained = online && !wasOnline.current
    wasOnline.current = online
    if (!regained || isLocal) return
    retryFields()
    const queued = store.get(surveyId)
    if (!hasQueuedWork(queued)) return
    void syncOne(surveyId, { includeFields: Boolean(queued.submitQueuedAt) }).catch(() => undefined)
  }, [online, isLocal, retryFields, store, surveyId, syncOne])

  // A conflict stops the queue. Once the form's fields are saved it is settled, so photos and rows continue.
  const conflictSettled =
    online &&
    editable &&
    entry?.issue?.kind === "conflict" &&
    (autosave.status.kind === "synced" || autosave.status.kind === "idle") &&
    !autosave.hasPending
  useEffect(() => {
    if (!conflictSettled) return
    void store
      .update(surveyId, (current) => ({ ...current, issue: null }))
      .then(() => syncOne(surveyId, { includeFields: false }))
      .catch(() => undefined)
  }, [conflictSettled, store, surveyId, syncOne])

  // Leaving the app must not lose an owner that is still being typed.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next !== "active") void flushOwnerEdits().catch(() => undefined)
    })
    return () => subscription.remove()
  }, [])

  // A survey started without a connection is registered on the server as soon as one is available.
  useEffect(() => {
    if (!isLocal || !online || registering.current) return
    registering.current = true
    void (async () => {
      await flushOwnerEdits().catch(() => undefined)
      await flush()
      const result = await syncOne(surveyId, { includeFields: false })
      if (isLocalId(result.surveyId)) {
        if (result.status !== "synced") setMessage(result.message)
        return
      }
      await moveTo(result.surveyId)
      router.replace({ pathname: "/(app)/surveys/[id]/edit", params: { id: result.surveyId, step } })
    })()
      .catch(() => undefined)
      .finally(() => {
        registering.current = false
      })
  }, [isLocal, online, surveyId, syncOne, flush, moveTo, router, step])

  const scrollToField = useCallback(
    (issues: readonly Requirement[]) => {
      // Wait for the target step to render before measuring it.
      setTimeout(() => {
        const content = contentRef.current
        const target = issues
          .map((issue) => (issue.field ? anchors.get(issue.field.replace(/^owners.*/, "owners")) : null))
          .find(Boolean)
        if (!content || !target?.current) {
          scrollRef.current?.scrollTo({ y: 0, animated: true })
          return
        }
        target.current.measureLayout(content, (_x, y) => {
          scrollRef.current?.scrollTo({ y: Math.max(0, y - spacing.lg), animated: true })
        })
      }, 80)
    },
    [anchors]
  )

  const goTo = useCallback(
    (next: StepId, options?: { issues?: readonly Requirement[] }) => {
      void saveAll().catch(() => undefined)
      setMessage(null)
      setStep(next)
      scrollRef.current?.scrollTo({ y: 0, animated: false })
      if (options?.issues) {
        setAttempted((prev) => ({ ...prev, [next]: true }))
        scrollToField(options.issues)
      }
    },
    [saveAll, scrollToField]
  )

  const finishEditSession = useCallback(async () => {
    if (isLocal) return
    const operationId = await peekEditSessionId(surveyId)
    if (!operationId) return
    try {
      await completeSurveyEditSession(surveyId, operationId)
      await clearEditSessionId(surveyId)
    } catch {
      // Session complete is best-effort; unsynced field data stays on device.
    }
  }, [isLocal, surveyId])

  const leave = useCallback(() => {
    void saveAll()
      .then(() => finishEditSession())
      .catch(() => undefined)
    if (router.canGoBack()) router.back()
    else router.replace("/")
  }, [router, saveAll, finishEditSession])

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      const previous = previousStepId(step)
      if (previous && editable) goTo(previous)
      else leave()
      return true
    })
    return () => subscription.remove()
  }, [step, editable, goTo, leave])

  const startCorrection = async () => {
    if (!record) return
    setReopening(true)
    setMessage(null)
    try {
      cache.write(await reopenSurvey(record.id))
      invalidateLists()
      await query.refetch()
    } catch (error) {
      setMessage(getApiErrorMessage(error, "Could not start the correction. Try again."))
    } finally {
      setReopening(false)
    }
  }

  const askToSubmit = () => {
    if (requirements.length > 0) {
      const target = requirements[0]!.step
      goTo(target, { issues: requirements.filter((issue) => issue.step === target) })
      return
    }
    setConfirming(true)
  }

  const submit = async () => {
    if (!submitFlight.current.tryBegin()) return
    setSubmitting(true)
    setServerErrors([])
    setMessage(null)
    try {
      const saved = await saveAll()
      if (!saved.ok && saved.reason === "rejected") {
        setConfirming(false)
        setMessage(saved.message)
        return
      }
      // The request is stored first. It is sent only after every edit, owner, floor and photo has arrived.
      await store.update(surveyId, (current) => ({ ...current, submitQueuedAt: new Date().toISOString(), issue: null }))
      const result = online && !isLocal ? await syncOne(surveyId) : null
      setConfirming(false)
      if (result?.status === "blocked") {
        await store.update(surveyId, (current) => ({ ...current, submitQueuedAt: null }))
        const messages = result.message.split("\n").filter(Boolean)
        setServerErrors(messages)
        const target = messages
          .map((item) => stepForSubmitIssue({ message: item }) ?? stepForServerMessage(item))
          .find((item): item is StepId => item !== null)
        if (target) setStep(target)
        setAttempted((prev) => (target ? { ...prev, [target]: true } : prev))
        scrollRef.current?.scrollTo({ y: 0, animated: true })
        void query.refetch()
        return
      }
      const submitted = result?.status === "synced" && result.submitted
      if (submitted) await finishEditSession()
      router.dismissTo({ pathname: "/(app)/survey", params: { [submitted ? "submitted" : "queued"]: surveyId } })
    } catch (error) {
      setConfirming(false)
      setMessage(getApiErrorMessage(error, "This survey could not be submitted. Your changes are saved. Try again."))
    } finally {
      submitFlight.current.end()
      setSubmitting(false)
    }
  }

  if (!record && query.isPending && !isLocalId(surveyId)) {
    return (
      <Screen>
        <StatusView variant="loading" title="Loading survey…" />
      </Screen>
    )
  }
  if (!record || !snapshot || !progress || !autosave.fields) {
    return (
      <Screen>
        <StatusView
          variant="error"
          title="Could not load survey"
          description={
            query.error
              ? getApiErrorMessage(query.error, "Check your connection and try again.")
              : "This survey is no longer on this device. Look for it in your survey list."
          }
          actionLabel={query.error ? "Try again" : "Back"}
          onAction={() => (query.error ? void query.refetch() : leave())}
          secondaryLabel={query.error ? "Back" : undefined}
          onSecondary={leave}
        />
      </Screen>
    )
  }

  const bucket = fieldBucket(record.surveyStatus, record.qcStatus)
  const isLast = step === "review"
  const nextId = nextStepId(step)
  const previousId = previousStepId(step)
  const identity = propertyIdPreview({
    ulbCode: record.ulbCode ?? record.ulb?.code,
    wardNo: record.ward?.wardNumber,
    currentWard: record.ward,
    originalWard: record.originalWard,
    storedWardNumber: record.wardNumber,
    parcelNo: autosave.fields.parcelNumber,
    unitNo: autosave.fields.unitSubNo,
    propertyUse: autosave.fields.propertyUse,
  })
  const subtitle = [displayPropertyId(identity), record.ward ? `${t("Ward")} ${record.ward.wardNumber}` : null]
    .filter(Boolean)
    .join(" · ")

  const next = async () => {
    if (!nextId || advancing) return
    let ownerSaveFailed = false
    if (editable && step === "owner") {
      // An owner that is typed but not saved yet counts. Save it, then check the step.
      setAdvancing(true)
      try {
        await flushOwnerEdits()
      } catch {
        ownerSaveFailed = true
      }
      await new Promise((resolve) => setTimeout(resolve, 80))
      setAdvancing(false)
    }
    const blockers = editable ? stepRequirements(latestSnapshot.current ?? snapshot, step) : []
    if (ownerSaveFailed && blockers.length === 0) {
      setMessage("Could not save this owner. Try again.")
      scrollRef.current?.scrollTo({ y: 0, animated: true })
      return
    }
    if (blockers.length > 0) {
      setAttempted((prev) => ({ ...prev, [step]: true }))
      scrollToField(blockers)
      return
    }
    goTo(nextId)
  }

  const conflict = autosave.conflict
  return (
    <Screen padded={false} keyboard>
      <SurveyHeader
        title={HEADER_TITLES[step]}
        subtitle={subtitle}
        step={step}
        progress={progress}
        completionPercent={overallCompletionPercent(progress)}
        bucket={bucket}
        syncStatus={editable ? autosave.status : null}
        onBack={leave}
        onRetrySync={autosave.retry}
        onSelectStep={(target) => goTo(target)}
      />
      <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll}>
        <FieldAnchorProvider value={anchors}>
          <View ref={contentRef} collapsable={false} style={styles.body}>
            {conflict ? (
              <Notice tone="warning" title="Someone else changed this survey">
                {conflict.keys
                  .filter((key) => !GPS_DETAILS.includes(key))
                  .map((key) => (
                    <View key={key} style={styles.conflict}>
                      <Text variant="label">{t(conflictLabel(key))}</Text>
                      <Text variant="caption" tone="secondary">
                        {`${t("Yours")}: ${conflictValue(autosave.fields?.[key as keyof typeof autosave.fields])}`}
                      </Text>
                      <Text variant="caption" tone="secondary">
                        {`${t("On the server")}: ${conflictValue(conflict.server[key as keyof typeof conflict.server])}`}
                      </Text>
                    </View>
                  ))}
                <View style={styles.conflictActions}>
                  <Button title="Keep my values" onPress={() => autosave.resolveConflict("mine")} />
                  <Button
                    title="Use server values"
                    variant="secondary"
                    onPress={() => autosave.resolveConflict("server")}
                  />
                </View>
              </Notice>
            ) : autosave.status.kind === "failed" ? (
              <Notice
                tone="danger"
                title="Not saved"
                message={autosave.status.message}
                actionLabel="Try again"
                onAction={autosave.retry}
              />
            ) : null}
            {message ? <Notice tone="danger" message={message} /> : null}
            {entry?.issue && !conflict && !message && serverErrors.length === 0 ? (
              <Notice
                tone="danger"
                title="Sync failed"
                message={entry.issue.message}
                actionLabel={isLocal ? undefined : "Try again"}
                onAction={() => void syncOne(surveyId, { includeFields: false }).catch(() => undefined)}
              />
            ) : null}
            {bucket === "needsCorrection" ? (
              <CorrectionPanel
                record={record}
                canReopen={isWorker && needsReopenBeforeEdit(record.surveyStatus)}
                reopening={reopening}
                showHint={editable}
                onReopen={() => void startCorrection()}
                onGoTo={(target) => goTo(target, { issues: [] })}
              />
            ) : null}
            {entry?.submitQueuedAt ? (
              <Notice
                tone="progress"
                title="Waiting to submit"
                message="This survey is sent for review when you are back online."
              />
            ) : !editable && bucket !== "needsCorrection" ? (
              <Notice
                tone="neutral"
                message={
                  isWorker ? "This survey is locked while it is with QC." : "You can view this survey but not edit it."
                }
              />
            ) : null}
            {serverErrors.length > 0 ? (
              <Notice tone="danger" title="The survey was not accepted">
                {serverErrors.map((item) => (
                  <Text key={item} variant="label">
                    {item}
                  </Text>
                ))}
              </Notice>
            ) : null}
            {showErrors && !isLast && progress[step].missing.length > 0 ? (
              <Notice tone="danger" title={SECTION_BLOCKED_MESSAGE} />
            ) : null}
            {isLast ? (
              <>
                {requirements.length > 0 && editable ? (
                  <Notice tone="warning" title="Still needed before you submit">
                    {requirements.map((item) => (
                      <Button
                        key={`${item.field ?? ""}-${item.message}`}
                        title={`${t(STEP_TITLES[item.step])}: ${t(item.message)}`}
                        variant="ghost"
                        onPress={() => goTo(item.step, { issues: [item] })}
                        style={styles.requirement}
                      />
                    ))}
                  </Notice>
                ) : null}
                <ReviewSection
                  snapshot={snapshot}
                  record={record}
                  editable={editable}
                  onEdit={(target) => goTo(target, { issues: [] })}
                />
              </>
            ) : (
              <SurveyStepBody
                step={step}
                record={record}
                fields={autosave.fields}
                editable={editable}
                canPickWard={canPickWard}
                setFields={autosave.setFields}
                showErrors={showErrors}
                fieldErrors={fieldErrors}
              />
            )}
          </View>
        </FieldAnchorProvider>
      </ScrollView>
      <BottomActionBar
        onBack={previousId ? () => goTo(previousId) : undefined}
        nextTitle={
          !isLast
            ? "Continue"
            : !editable
              ? "Done"
              : bucket === "needsCorrection"
                ? "Resubmit for review"
                : "Submit for review"
        }
        busy={submitting || advancing}
        onNext={!isLast ? () => void next() : editable ? askToSubmit : leave}
      />
      <ConfirmSheet
        visible={confirming}
        title={bucket === "needsCorrection" ? "Resubmit this survey?" : "Submit this survey?"}
        message={
          online
            ? "It goes to QC for review. You cannot edit it unless it is returned for correction."
            : "You are offline. It stays on this phone and is submitted when you are back online. You cannot edit it after that unless it is returned."
        }
        confirmLabel="Submit survey"
        busy={submitting}
        onConfirm={() => void submit()}
        onClose={() => setConfirming(false)}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1 },
  body: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.lg },
  conflict: { paddingVertical: spacing.xs },
  conflictActions: { gap: spacing.sm, marginTop: spacing.sm },
  requirement: { alignItems: "flex-start", paddingHorizontal: 0 },
})
