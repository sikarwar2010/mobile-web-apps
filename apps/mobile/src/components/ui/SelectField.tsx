import { useI18n } from "@/lib/i18n"
import { colors, radius, spacing, theme, touchTarget } from "@/theme"
import { useMemo, useState } from "react"
import { FlatList, Pressable, StyleSheet, View } from "react-native"
import { Button } from "./Button"
import { FieldLabel, FieldMessage } from "./FieldLabel"
import { Icon } from "./Icon"
import { SearchField } from "./SearchField"
import { Sheet } from "./Sheet"
import { Text } from "./Text"

export type SelectOption = { value: string; label: string }

export type SelectFieldProps = {
  label: string
  value: string | null
  onChange: (next: string | null) => void
  options: readonly SelectOption[]
  required?: boolean
  disabled?: boolean
  loading?: boolean
  error?: string | null
  helper?: string
  onRetry?: () => void
  placeholder?: string
  /** Shown when the stored value is no longer in the option list. */
  valueLabel?: string
}

/** Short lists fit on one sheet; longer ones get a search box. */
const SEARCH_MIN_OPTIONS = 8

/** The single picker for wards, catalog values and enums on every platform. Option labels are shown as stored. */
export function SelectField({
  label,
  value,
  onChange,
  options,
  required,
  disabled,
  loading,
  error,
  helper,
  onRetry,
  placeholder = "Select",
  valueLabel,
}: SelectFieldProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const selected = options.find((option) => option.value === value)
  const display = selected?.label ?? (value ? (valueLabel ?? value) : t(placeholder))
  const blocked = Boolean(disabled || loading)
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return options
    return options.filter(
      (option) => option.label.toLowerCase().includes(needle) || option.value.toLowerCase().includes(needle)
    )
  }, [options, query])

  const close = () => {
    setOpen(false)
    setQuery("")
  }

  return (
    <View style={styles.wrap}>
      <FieldLabel label={label} required={required} />
      <Pressable
        accessibilityRole="combobox"
        accessibilityLabel={`${t(label)}${required ? `, ${t("required")}` : ""}`}
        accessibilityValue={{ text: loading ? t("Loading options…") : display }}
        accessibilityState={{ disabled: blocked, expanded: open }}
        disabled={blocked}
        onPress={() => setOpen(true)}
        style={[styles.trigger, blocked && styles.readOnly, error ? styles.triggerError : null]}
      >
        <Text tone={value ? "default" : "secondary"} style={styles.flex} numberOfLines={2}>
          {loading ? t("Loading options…") : display}
        </Text>
        <Icon name="expand-more" color={blocked ? colors.textDisabled : colors.primary} />
      </Pressable>
      <FieldMessage error={error} helper={helper} />
      {error && onRetry ? <Button title="Retry" variant="secondary" onPress={onRetry} /> : null}

      <Sheet visible={open} title={label} onClose={close} scroll={false}>
        <View style={styles.body}>
          {options.length >= SEARCH_MIN_OPTIONS ? (
            <SearchField value={query} onChangeText={setQuery} placeholder="Search options" />
          ) : null}
          <FlatList
            data={filtered}
            keyExtractor={(item) => item.value}
            keyboardShouldPersistTaps="handled"
            initialNumToRender={14}
            style={styles.list}
            ListEmptyComponent={
              <Text tone="secondary" style={styles.empty}>
                {t(options.length === 0 ? "No options available." : "No matching options.")}
              </Text>
            }
            renderItem={({ item }) => {
              const isSelected = item.value === value
              return (
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ checked: isSelected }}
                  onPress={() => {
                    onChange(item.value)
                    close()
                  }}
                  style={({ pressed }) => [
                    styles.option,
                    isSelected && styles.optionSelected,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text
                    variant={isSelected ? "bodyStrong" : "body"}
                    tone={isSelected ? "primary" : "default"}
                    style={styles.flex}
                  >
                    {item.label}
                  </Text>
                  {isSelected ? <Icon name="check" color={colors.primary} /> : null}
                </Pressable>
              )
            }}
          />
          {!required && value ? (
            <Button
              title="Clear selection"
              variant="secondary"
              onPress={() => {
                onChange(null)
                close()
              }}
            />
          ) : null}
        </View>
      </Sheet>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs + 2 },
  flex: { flex: 1 },
  trigger: {
    minHeight: theme.controlHeight,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  triggerError: { borderColor: colors.danger },
  readOnly: { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
  body: { flexShrink: 1, gap: spacing.md, paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  list: { flexGrow: 0, flexShrink: 1 },
  option: {
    minHeight: touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  optionSelected: { backgroundColor: colors.primaryMuted },
  pressed: { backgroundColor: colors.surfaceMuted },
  empty: { paddingVertical: spacing.xl, textAlign: "center" },
})
