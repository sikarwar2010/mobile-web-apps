import { Button, ConfirmSheet, IconButton, ListGroup, Notice, Section, Sheet, Text } from "@/components/ui"
import { useI18n } from "@/lib/i18n"
import { getApiErrorMessage } from "@/services/api/client"
import { colors, spacing, touchTarget } from "@/theme"
import { isExcludedFromPlotAreaCheck, isOpenLandPropertyUse, sqFtToSqMeter } from "@workspace/validation"
import { useState } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import { measureNumber } from "../lib/area-summary"
import { isDuplicateFloor, missingFloorFields } from "../lib/floor-draft"
import { optionLabel } from "../lib/labels"
import { newRowId, useChildWrites } from "../offline/use-child-writes"
import {
  CONSTRUCTION_TYPES,
  FLOOR_POSITIONS,
  USAGE_FACTORS,
  USAGE_TYPES,
  type ConstructionType,
  type FloorPosition,
  type SurveyFloor,
  type UsageFactor,
  type UsageType,
} from "../types"
import { AreaMeasurePair } from "./area-measure-pair"
import { CatalogSelect, EnumSelect } from "./SurveySelect"

export type FloorListMode = "built-up" | "open-land"

const COPY: Record<FloorListMode, { title: string; empty: string; add: string; edit: string }> = {
  "built-up": {
    title: "Built-up floors",
    empty: "Add each constructed level: ground floor, first floor and so on.",
    add: "Add built-up floor",
    edit: "Edit floor",
  },
  "open-land": {
    title: "Open land",
    empty: "Add a row if part of the plot is vacant.",
    add: "Add open land",
    edit: "Edit open land",
  },
}

type Draft = {
  id: string | null
  position: FloorPosition | null
  usageFactor: UsageFactor | null
  usageType: UsageType | null
  construction: ConstructionType | null
  area: number | null
}

function positionsForMode(mode: FloorListMode, current: FloorPosition | null): FloorPosition[] {
  const base: FloorPosition[] =
    mode === "built-up" ? FLOOR_POSITIONS.filter((item) => item !== "OPEN_LAND") : ["OPEN_LAND"]
  return current !== null && !base.includes(current) ? [current, ...base] : base
}

export function FloorsEditor({
  surveyId,
  floors,
  editable,
  mode,
  propertyUse,
}: {
  surveyId: string
  floors: SurveyFloor[]
  editable: boolean
  mode: FloorListMode
  propertyUse: string | null
}) {
  const { t } = useI18n()
  const write = useChildWrites(surveyId)
  const copy = COPY[mode]
  const [draft, setDraft] = useState<Draft | null>(null)
  const [deleting, setDeleting] = useState<SurveyFloor | null>(null)
  const [showErrors, setShowErrors] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const visible = floors.filter(
    (floor) => isExcludedFromPlotAreaCheck(floor.floorPosition, floor.usageFactor) === (mode === "open-land")
  )
  const addDisabled = mode === "built-up" && isOpenLandPropertyUse(propertyUse)

  const openForm = (floor: SurveyFloor | null) => {
    setError(null)
    setShowErrors(false)
    setDraft({
      id: floor?.id ?? null,
      position: floor?.floorPosition ?? (mode === "open-land" ? "OPEN_LAND" : null),
      usageFactor: floor?.usageFactor ?? null,
      usageType: floor?.usageType ?? null,
      construction: floor?.constructionType ?? null,
      area: floor ? measureNumber(floor.areaSqFt) : null,
    })
  }
  const change = (patch: Partial<Draft>) => setDraft((current) => (current ? { ...current, ...patch } : current))

  const run = async (action: () => Promise<void>, done: () => void) => {
    setBusy(true)
    setError(null)
    try {
      await action()
      done()
    } catch (e) {
      setError(getApiErrorMessage(e, "Could not save this floor. Try again."))
    } finally {
      setBusy(false)
    }
  }

  const save = () => {
    if (!draft || busy) return
    const { position, usageFactor, usageType, construction, area } = draft
    const missing = missingFloorFields({ position, area, usageFactor, usageType, construction })
    if (missing.length > 0 || !position || !usageFactor || !usageType || !construction || area === null) {
      setShowErrors(true)
      return
    }
    if (
      isDuplicateFloor(floors, { id: draft.id, floorPosition: position, usageFactor, constructionType: construction })
    ) {
      setError("This floor is already added.")
      return
    }
    const body = { floorPosition: position, usageFactor, usageType, constructionType: construction, areaSqFt: area }
    void run(
      () => write({ kind: "floor", action: draft.id ? "update" : "create", id: draft.id ?? newRowId(), body }),
      () => setDraft(null)
    )
  }
  const requiredError = (value: unknown) => (showErrors && value === null ? "Required" : undefined)

  return (
    <Section title={copy.title}>
      {visible.length === 0 ? (
        <Text variant="label" tone="secondary">
          {t(copy.empty)}
        </Text>
      ) : (
        <ListGroup>
          {visible.map((floor) => {
            const sqFt = measureNumber(floor.areaSqFt)
            const sqMeter = sqFt === null ? null : sqFtToSqMeter(sqFt)
            const name = optionLabel(floor.floorPosition)
            const details = [
              optionLabel(floor.usageFactor),
              floor.usageType ? optionLabel(floor.usageType) : null,
              optionLabel(floor.constructionType),
            ].filter(Boolean)
            return (
              <View key={floor.id} style={styles.row}>
                <Pressable
                  accessibilityRole={editable ? "button" : undefined}
                  accessibilityHint={editable ? t("Opens this floor for editing") : undefined}
                  disabled={!editable}
                  onPress={() => openForm(floor)}
                  style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}
                >
                  <Text variant="bodyStrong">{name}</Text>
                  <Text variant="caption" tone="secondary">
                    {details.join(" · ")}
                  </Text>
                  {sqFt === null ? null : (
                    <Text variant="caption" tone="secondary">
                      {`${String(sqFt)} sq ft${sqMeter == null ? "" : ` · ${String(sqMeter)} sq m`}`}
                    </Text>
                  )}
                </Pressable>
                {editable ? (
                  <IconButton
                    icon="delete-outline"
                    label={`Delete ${name}`}
                    color={colors.danger}
                    onPress={() => {
                      setError(null)
                      setDeleting(floor)
                    }}
                  />
                ) : null}
              </View>
            )
          })}
        </ListGroup>
      )}
      {editable ? (
        <Button title={copy.add} icon="add" variant="secondary" disabled={addDisabled} onPress={() => openForm(null)} />
      ) : null}
      {editable && addDisabled ? (
        <Text variant="caption" tone="secondary">
          {t("Built-up floors are not used when the property is open land.")}
        </Text>
      ) : null}

      {draft ? (
        <Sheet
          visible
          title={draft.id ? copy.edit : copy.add}
          onClose={() => setDraft(null)}
          footer={
            <>
              <Button
                title="Cancel"
                variant="secondary"
                disabled={busy}
                onPress={() => setDraft(null)}
                style={styles.flex}
              />
              <Button title={draft.id ? "Save floor" : "Add floor"} loading={busy} onPress={save} style={styles.flex} />
            </>
          }
        >
          {error ? <Notice tone="danger" message={error} /> : null}
          <EnumSelect
            label="Floor"
            required
            options={positionsForMode(mode, draft.position)}
            value={draft.position}
            disabled={mode === "open-land"}
            error={requiredError(draft.position)}
            onChange={(position) => change({ position })}
          />
          <AreaMeasurePair
            sqFt={draft.area}
            sqMeter={draft.area === null ? null : (sqFtToSqMeter(draft.area) ?? null)}
            required
            error={requiredError(draft.area)}
            onCommit={(pair) => change({ area: pair.sqFt })}
          />
          <CatalogSelect
            category="USAGE_FACTOR"
            allowed={USAGE_FACTORS}
            label="Usage factor"
            required
            value={draft.usageFactor}
            error={requiredError(draft.usageFactor)}
            onChange={(usageFactor) => change({ usageFactor })}
          />
          <CatalogSelect
            category="USAGE_TYPE"
            allowed={USAGE_TYPES}
            label="Usage type"
            required
            value={draft.usageType}
            error={requiredError(draft.usageType)}
            onChange={(usageType) => change({ usageType })}
          />
          <CatalogSelect
            category="CONSTRUCTION_TYPE"
            allowed={CONSTRUCTION_TYPES}
            label="Construction type"
            required
            value={draft.construction}
            error={requiredError(draft.construction)}
            onChange={(construction) => change({ construction })}
          />
        </Sheet>
      ) : null}
      <ConfirmSheet
        visible={deleting !== null}
        title="Delete this floor?"
        message="The floor and its area are removed from this survey."
        confirmLabel="Delete floor"
        destructive
        busy={busy}
        error={error}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          if (!deleting) return
          void run(
            () => write({ kind: "floor", action: "delete", id: deleting.id }),
            () => setDeleting(null)
          )
        }}
      />
    </Section>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center", paddingRight: spacing.xs },
  rowMain: { flex: 1, minHeight: touchTarget, gap: 2, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  pressed: { backgroundColor: colors.surfaceMuted },
})
