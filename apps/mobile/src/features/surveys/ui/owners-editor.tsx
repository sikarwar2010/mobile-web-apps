import { Button, ConfirmSheet, IconButton, Notice, Section, Text, cardStyle } from "@/components/ui"
import { useI18n } from "@/lib/i18n"
import { getApiErrorMessage } from "@/services/api/client"
import { colors, spacing } from "@/theme"
import { OWNER_NAME_UNAVAILABLE } from "@workspace/validation"
import { useCallback, useEffect, useRef, useState } from "react"
import { StyleSheet, View } from "react-native"
import { digitsOnly, indianMobileRequiredError, phoneError } from "../lib/field-format"
import { registerOwnerFlush } from "../lib/owner-flush"
import { ownerContactPatch, primaryOwnerId, sortOwners } from "../lib/owner-mapping"
import type { SurveyCoOwner, SurveyPatch } from "../types"
import type { OwnerBody } from "../offline/outbox"
import { useSync } from "../offline/SyncProvider"
import { newRowId, useChildWrites } from "../offline/use-child-writes"
import { FieldAnchor } from "./field-anchor"
import { BoundTextField, FieldStack } from "./primitives"

const OWNER_SAVE_DELAY_MS = 1_000

type Draft = {
  name: string
  fatherOrHusbandName: string
  mobile: string
  alternateMobile: string
}

const EMPTY_DRAFT: Draft = { name: "", fatherOrHusbandName: "", mobile: "", alternateMobile: "" }

function blankToNull(value: string): string | null {
  const trimmed = value.trim()
  return trimmed === "" ? null : trimmed
}

function toWrite(draft: Draft): OwnerBody {
  return {
    name: draft.name.trim(),
    fatherOrHusbandName: blankToNull(draft.fatherOrHusbandName),
    mobile: blankToNull(draft.mobile),
    alternateMobile: blankToNull(draft.alternateMobile),
  }
}

function sameDraft(left: Draft, right: Draft): boolean {
  return (
    left.name.trim() === right.name.trim() &&
    left.fatherOrHusbandName.trim() === right.fatherOrHusbandName.trim() &&
    left.mobile.trim() === right.mobile.trim() &&
    left.alternateMobile.trim() === right.alternateMobile.trim()
  )
}

function draftFromOwner(owner: SurveyCoOwner): Draft {
  return {
    name: owner.name,
    fatherOrHusbandName: owner.fatherOrHusbandName ?? "",
    mobile: owner.mobile ?? "",
    alternateMobile: owner.alternateMobile ?? "",
  }
}

type ContactHandler = (patch: Pick<SurveyPatch, "mobileNumber" | "alternateMobile">) => void

export function OwnersEditor({
  surveyId,
  coOwners,
  editable,
  onPrimaryContact,
  showErrors = false,
  fieldErrors = {},
}: {
  surveyId: string
  coOwners: SurveyCoOwner[]
  editable: boolean
  onPrimaryContact: ContactHandler
  showErrors?: boolean
  fieldErrors?: Record<string, string>
}) {
  const { t } = useI18n()
  const { store } = useSync()
  const owners = sortOwners(coOwners)
  const primaryId = primaryOwnerId(owners)
  const [adding, setAdding] = useState(owners.length === 0)
  const showForm = editable && (adding || owners.length === 0)

  return (
    <FieldAnchor name="owners">
      <Section title="Owners">
        {showErrors && fieldErrors.owners ? (
          <Text variant="caption" tone="danger">
            {t(fieldErrors.owners)}
          </Text>
        ) : null}
        <FieldStack>
          {owners.map((owner, index) => (
            <OwnerCard
              key={store.rowKey(owner.id)}
              surveyId={surveyId}
              owner={owner}
              ownerIndex={index}
              isPrimary={owner.id === primaryId}
              nextOwner={owners[index === 0 ? 1 : 0] ?? null}
              editable={editable}
              onPrimaryContact={onPrimaryContact}
              showErrors={showErrors}
              fieldErrors={fieldErrors}
            />
          ))}
          {showForm ? (
            <NewOwnerForm
              surveyId={surveyId}
              number={owners.length + 1}
              isPrimary={owners.length === 0}
              onPrimaryContact={onPrimaryContact}
              showErrors={showErrors && owners.length === 0}
              onSaved={() => setAdding(false)}
              onCancel={owners.length > 0 ? () => setAdding(false) : undefined}
            />
          ) : null}
          {editable && !showForm ? (
            <Button title="Add another owner" icon="add" variant="secondary" onPress={() => setAdding(true)} />
          ) : null}
        </FieldStack>
      </Section>
    </FieldAnchor>
  )
}

function OwnerCard({
  surveyId,
  owner,
  ownerIndex,
  isPrimary,
  nextOwner,
  editable,
  onPrimaryContact,
  showErrors,
  fieldErrors,
}: {
  surveyId: string
  owner: SurveyCoOwner
  ownerIndex: number
  isPrimary: boolean
  /** Becomes the survey contact when this owner is the first one and is removed. */
  nextOwner: SurveyCoOwner | null
  editable: boolean
  onPrimaryContact: ContactHandler
  showErrors: boolean
  fieldErrors: Record<string, string>
}) {
  const { t } = useI18n()
  const write = useChildWrites(surveyId)
  const [draft, setDraft] = useState<Draft>(() => draftFromOwner(owner))
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const latest = useRef(draft)
  const saved = useRef(draft)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const removed = useRef(false)

  const save = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const next = latest.current
    if (removed.current || !next.name.trim() || sameDraft(next, saved.current)) return
    const previous = saved.current
    saved.current = next
    try {
      await write({ kind: "owner", action: "update", id: owner.id, body: toWrite(next) })
      setError(null)
    } catch (e) {
      saved.current = previous
      setError(getApiErrorMessage(e, "Could not save this owner. Try again."))
      throw e
    }
  }, [write, owner.id])

  useEffect(() => registerOwnerFlush(save), [save])

  const change = (next: Draft) => {
    latest.current = next
    setDraft(next)
    const contact = ownerContactPatch({
      isPrimary,
      mobile: blankToNull(next.mobile),
      alternateMobile: blankToNull(next.alternateMobile),
    })
    if (contact) onPrimaryContact(contact)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => void save().catch(() => undefined), OWNER_SAVE_DELAY_MS)
  }

  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      removed.current = true
      await write({ kind: "owner", action: "delete", id: owner.id })
      if (isPrimary) {
        onPrimaryContact({
          mobileNumber: nextOwner?.mobile ?? null,
          alternateMobile: nextOwner?.alternateMobile ?? null,
        })
      }
      setConfirming(false)
    } catch (e) {
      removed.current = false
      setError(getApiErrorMessage(e, "Could not remove this owner. Try again."))
    } finally {
      setBusy(false)
    }
  }

  const prefix = `owners[${ownerIndex}]`
  return (
    <View style={[cardStyle, styles.card]}>
      <View style={styles.cardHeader}>
        <Text variant="bodyStrong" style={styles.flex}>
          {t("Owner {number}", { number: ownerIndex + 1 })}
        </Text>
        {editable ? (
          <IconButton
            icon="delete-outline"
            label="Remove owner"
            color={colors.danger}
            onPress={() => {
              setError(null)
              setConfirming(true)
            }}
          />
        ) : null}
      </View>
      {error && !confirming ? (
        <Notice
          tone="danger"
          message={error}
          actionLabel="Try again"
          onAction={() => void save().catch(() => undefined)}
        />
      ) : null}
      <OwnerFields
        draft={draft}
        editable={editable}
        showErrors={showErrors}
        nameError={showErrors ? fieldErrors[`${prefix}.name`] : undefined}
        fatherError={showErrors ? fieldErrors[`${prefix}.fatherOrHusbandName`] : undefined}
        mobileError={
          phoneError(draft.mobile || null) ??
          (showErrors
            ? (fieldErrors[`${prefix}.mobile`] ?? indianMobileRequiredError(draft.mobile || null))
            : undefined)
        }
        alternateError={phoneError(draft.alternateMobile || null)}
        onChange={change}
      />
      <ConfirmSheet
        visible={confirming}
        title="Remove this owner?"
        message="The owner's name and phone numbers are removed from this survey."
        confirmLabel="Remove owner"
        destructive
        busy={busy}
        error={error}
        onConfirm={() => void remove()}
        onClose={() => setConfirming(false)}
      />
    </View>
  )
}

function NewOwnerForm({
  surveyId,
  number,
  isPrimary,
  onPrimaryContact,
  showErrors,
  onSaved,
  onCancel,
}: {
  surveyId: string
  number: number
  isPrimary: boolean
  onPrimaryContact: ContactHandler
  showErrors: boolean
  onSaved: () => void
  onCancel?: () => void
}) {
  const { t } = useI18n()
  const write = useChildWrites(surveyId)
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  const [busy, setBusy] = useState(false)
  const [nameError, setNameError] = useState<string | undefined>()
  const [error, setError] = useState<string | null>(null)
  const latest = useRef(draft)
  const creating = useRef(false)

  const persist = useCallback(async (): Promise<void> => {
    const next = latest.current
    if (!next.name.trim() || creating.current) return
    creating.current = true
    setBusy(true)
    setError(null)
    try {
      const body = toWrite(next)
      await write({ kind: "owner", action: "create", id: newRowId(), body })
      latest.current = EMPTY_DRAFT
      const contact = ownerContactPatch({ isPrimary, mobile: body.mobile, alternateMobile: body.alternateMobile })
      if (contact) onPrimaryContact(contact)
      setDraft(EMPTY_DRAFT)
      onSaved()
    } catch (e) {
      setError(getApiErrorMessage(e, "Could not save this owner. Try again."))
      throw e
    } finally {
      creating.current = false
      setBusy(false)
    }
  }, [write, isPrimary, onPrimaryContact, onSaved])

  useEffect(() => registerOwnerFlush(persist), [persist])

  return (
    <View style={[cardStyle, styles.card]}>
      <Text variant="bodyStrong">{t("Owner {number}", { number })}</Text>
      {error ? <Notice tone="danger" message={error} /> : null}
      <OwnerFields
        draft={draft}
        editable={!busy}
        showErrors={showErrors}
        nameError={nameError}
        mobileError={
          phoneError(draft.mobile || null) ?? (showErrors ? indianMobileRequiredError(draft.mobile || null) : undefined)
        }
        alternateError={phoneError(draft.alternateMobile || null)}
        onChange={(next) => {
          latest.current = next
          setDraft(next)
          if (next.name.trim()) setNameError(undefined)
        }}
      />
      <Button
        title="Save owner"
        variant="secondary"
        loading={busy}
        onPress={() => {
          if (!latest.current.name.trim()) {
            setNameError("Owner name is required.")
            return
          }
          void persist().catch(() => undefined)
        }}
      />
      {onCancel ? <Button title="Cancel" variant="ghost" disabled={busy} onPress={onCancel} /> : null}
    </View>
  )
}

function OwnerFields({
  draft,
  editable,
  onChange,
  showErrors,
  nameError,
  fatherError,
  mobileError,
  alternateError,
}: {
  draft: Draft
  editable: boolean
  onChange: (next: Draft) => void
  showErrors: boolean
  nameError?: string
  fatherError?: string
  mobileError?: string
  alternateError?: string
}) {
  return (
    <View style={styles.fields}>
      <BoundTextField
        label="Owner name"
        required
        value={draft.name}
        editable={editable}
        autoCapitalize="words"
        error={nameError ?? (showErrors && !draft.name.trim() ? "Owner name is required." : undefined)}
        onCommit={(name) => onChange({ ...draft, name })}
      />
      {editable ? (
        <Button
          title="Owner name unavailable"
          variant="ghost"
          disabled={draft.name === OWNER_NAME_UNAVAILABLE}
          onPress={() => onChange({ ...draft, name: OWNER_NAME_UNAVAILABLE })}
        />
      ) : null}
      <BoundTextField
        label="Father/Husband name"
        required
        value={draft.fatherOrHusbandName}
        editable={editable}
        autoCapitalize="words"
        error={
          fatherError ??
          (showErrors && !draft.fatherOrHusbandName.trim() ? "Father/Husband name is required." : undefined)
        }
        onCommit={(fatherOrHusbandName) => onChange({ ...draft, fatherOrHusbandName })}
      />
      <BoundTextField
        label="Mobile number"
        required
        value={draft.mobile}
        editable={editable}
        keyboardType="number-pad"
        format={(text) => digitsOnly(text).slice(0, 10)}
        error={mobileError}
        onCommit={(mobile) => onChange({ ...draft, mobile })}
      />
      <BoundTextField
        label="Alternate mobile number"
        value={draft.alternateMobile}
        editable={editable}
        keyboardType="number-pad"
        format={(text) => digitsOnly(text).slice(0, 10)}
        error={alternateError}
        onCommit={(alternateMobile) => onChange({ ...draft, alternateMobile })}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { gap: spacing.md },
  cardHeader: { flexDirection: "row", alignItems: "center", marginVertical: -spacing.sm, marginRight: -spacing.sm },
  fields: { gap: spacing.lg },
})
