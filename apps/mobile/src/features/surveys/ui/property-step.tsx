import { useState } from "react"
import { StyleSheet, View } from "react-native"
import { spacing } from "@/theme"
import { digitsOnly, parcelNumberError, parseConstructedYear, unitNumberError } from "../lib/field-format"
import type { SurveyEditableFields, SurveyPatch, SurveyRecord } from "../types"
import { ChoiceRadios } from "./choice-radios"
import { FieldAnchor } from "./field-anchor"
import { BoundTextField } from "./primitives"
import { WardField } from "./ward-field"

const SLUM_OPTIONS = [
  { value: "no", label: "Not in slum area" },
  { value: "yes", label: "Slum area" },
]

/** Ward, sector, parcel, unit, constructed year and slum. Ownership and use are collected on Taxation. */
export function PropertyStep({
  record,
  fields,
  editable,
  setFields,
  fieldError,
}: {
  record: SurveyRecord
  fields: SurveyEditableFields
  editable: boolean
  setFields: (patch: SurveyPatch) => void
  fieldError: (key: string) => string | undefined
}) {
  const [yearError, setYearError] = useState<string | undefined>()
  const digits = (key: "sectorNo" | "parcelNumber" | "unitSubNo") => (text: string) =>
    setFields({ [key]: text === "" ? null : text })
  return (
    <>
      <FieldAnchor name="wardId">
        <WardField
          ulbId={record.ulbId}
          value={fields.wardId || null}
          current={record.ward}
          disabled={!editable}
          error={fieldError("wardId")}
          onChange={(ward) => setFields({ wardId: ward.id })}
        />
      </FieldAnchor>
      <BoundTextField
        label="Sector number"
        helper="Optional. Municipal sector within the ward."
        value={fields.sectorNo}
        editable={editable}
        keyboardType="number-pad"
        format={digitsOnly}
        onCommit={digits("sectorNo")}
      />
      <View style={styles.row}>
        <View style={styles.cell}>
          <FieldAnchor name="parcelNumber">
            <BoundTextField
              label="Parcel number"
              required
              helper="5 digits"
              value={fields.parcelNumber}
              editable={editable}
              keyboardType="number-pad"
              maxLength={5}
              format={digitsOnly}
              error={
                fields.parcelNumber ? (parcelNumberError(fields.parcelNumber) ?? undefined) : fieldError("parcelNumber")
              }
              onCommit={digits("parcelNumber")}
            />
          </FieldAnchor>
        </View>
        <View style={styles.cell}>
          <FieldAnchor name="unitSubNo">
            <BoundTextField
              label="Unit number"
              required
              helper="3 digits"
              value={fields.unitSubNo}
              editable={editable}
              keyboardType="number-pad"
              maxLength={3}
              format={digitsOnly}
              error={fields.unitSubNo ? (unitNumberError(fields.unitSubNo) ?? undefined) : fieldError("unitSubNo")}
              onCommit={digits("unitSubNo")}
            />
          </FieldAnchor>
        </View>
      </View>
      <FieldAnchor name="constructedYear">
        <BoundTextField
          label="Constructed year"
          required
          helper="Year the building was built, for example 1998"
          value={fields.constructedYear === null ? null : String(fields.constructedYear)}
          editable={editable}
          keyboardType="number-pad"
          maxLength={4}
          format={digitsOnly}
          error={yearError ?? fieldError("constructedYear")}
          onCommit={(text) => {
            const parsed = parseConstructedYear(text)
            setYearError(parsed.pending ? undefined : (parsed.error ?? undefined))
            if (!parsed.pending && !parsed.error) setFields({ constructedYear: parsed.year })
          }}
        />
      </FieldAnchor>
      <ChoiceRadios
        label="Slum classification"
        helper="Whether the property is inside a notified slum area"
        options={SLUM_OPTIONS}
        value={fields.isSlum ? "yes" : "no"}
        disabled={!editable}
        onChange={(next) => setFields({ isSlum: next === "yes" })}
      />
    </>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start" },
  cell: { flex: 1 },
})
