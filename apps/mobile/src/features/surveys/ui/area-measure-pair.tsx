import { FieldMessage, TextField } from "@/components/ui"
import { spacing } from "@/theme"
import { StyleSheet, View } from "react-native"
import type { AreaPair } from "../lib/area-summary"
import { useAreaMeasureDraft } from "./area-measure-draft"

/** Two linked fields: typing in one unit fills the other. */
export function AreaMeasurePair({
  sqFt,
  sqMeter,
  editable = true,
  required,
  error,
  helper,
  onCommit,
}: {
  sqFt: number | null
  sqMeter: number | null
  editable?: boolean
  required?: boolean
  error?: string
  helper?: string
  onCommit?: (pair: AreaPair) => void
}) {
  const draft = useAreaMeasureDraft({ sqFt, sqMeter, editable, onCommit })
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <View style={styles.field}>
          <TextField
            label="Square feet"
            required={required}
            value={draft.sqFtText}
            editable={editable}
            keyboardType="decimal-pad"
            onChangeText={(text) => draft.apply("sqFt", text)}
            onBlur={() => draft.blur("sqFt")}
          />
        </View>
        <View style={styles.field}>
          <TextField
            label="Square metres"
            value={draft.sqMeterText}
            editable={editable}
            keyboardType="decimal-pad"
            onChangeText={(text) => draft.apply("sqMeter", text)}
            onBlur={() => draft.blur("sqMeter")}
          />
        </View>
      </View>
      <FieldMessage error={draft.error ?? error} helper={helper} />
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  row: { flexDirection: "row", gap: spacing.md },
  field: { flex: 1 },
})
