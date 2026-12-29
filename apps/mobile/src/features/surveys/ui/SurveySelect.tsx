import { SelectField, type SelectFieldProps, type SelectOption } from "@/components/ui"
import { useCatalogOptions, type FormCatalog } from "../hooks/use-catalog"
import { optionLabel, toOptions } from "../lib/labels"

export type { SelectOption }

/** Survey picker. A stored code that is no longer in the catalog keeps a readable label. */
export function SurveySelect(props: SelectFieldProps) {
  return (
    <SelectField {...props} valueLabel={props.valueLabel ?? (props.value ? optionLabel(props.value) : undefined)} />
  )
}

type TypedProps<T extends string> = Omit<SelectFieldProps, "options" | "value" | "onChange"> & {
  value: T | null
  onChange: (next: T | null) => void
}

export function EnumSelect<T extends string>({
  options,
  onChange,
  ...rest
}: TypedProps<T> & { options: readonly T[] }) {
  return (
    <SurveySelect
      {...rest}
      options={toOptions(options)}
      onChange={(next) => onChange(options.find((option) => option === next) ?? null)}
    />
  )
}

/** Loads one reference catalog and stores the entry code on the survey. */
export function CatalogSelect<T extends string>({
  category,
  allowed,
  error,
  onChange,
  ...rest
}: TypedProps<T> & { category: FormCatalog; allowed: readonly T[] }) {
  const catalog = useCatalogOptions(category)
  return (
    <SurveySelect
      {...rest}
      options={catalog.options.filter((option) => allowed.some((code) => code === option.value))}
      loading={catalog.loading}
      error={error ?? catalog.error}
      onRetry={catalog.error ? catalog.retry : undefined}
      onChange={(next) => onChange(allowed.find((code) => code === next) ?? null)}
    />
  )
}
