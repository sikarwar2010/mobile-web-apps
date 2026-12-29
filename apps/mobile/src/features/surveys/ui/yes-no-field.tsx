import { ChoiceRadios } from "./choice-radios"

const OPTIONS = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
]

export function YesNoField({
  label,
  value,
  onChange,
  disabled,
  required,
  error,
}: {
  label: string
  value: boolean | null
  onChange: (next: boolean) => void
  disabled?: boolean
  required?: boolean
  error?: string
}) {
  return (
    <ChoiceRadios
      label={label}
      required={required}
      disabled={disabled}
      value={value === null ? null : value ? "yes" : "no"}
      error={error}
      options={OPTIONS}
      onChange={(next) => onChange(next === "yes")}
    />
  )
}
