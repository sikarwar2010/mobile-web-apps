import { getApiErrorMessage } from "@/services/api/client"
import { useMemo } from "react"
import { useUlbWards } from "../hooks/queries"
import { sortWardsByNumber } from "../lib/ward-order"
import type { WardOption } from "../types"
import { SurveySelect } from "./SurveySelect"

type WardName = Pick<WardOption, "wardNumber" | "wardName" | "kind">

export function wardLabel(ward: WardName): string {
  return ward.kind === "ZERO" ? `ZERO · ${ward.wardName}` : `${ward.wardNumber} · ${ward.wardName}`
}

/** Ward picker for one ULB. The ward already on the survey stays selectable even if it was since retired. */
export function WardField({
  ulbId,
  value,
  current,
  disabled,
  error,
  onChange,
}: {
  ulbId: string
  value: string | null
  current?: (WardName & { id: string }) | null
  disabled?: boolean
  error?: string
  onChange: (ward: WardOption) => void
}) {
  const wards = useUlbWards(ulbId)
  const items = useMemo(() => sortWardsByNumber(wards.data?.items ?? []), [wards.data?.items])
  const options = useMemo(() => {
    const list = items.map((ward) => ({ value: ward.id, label: wardLabel(ward) }))
    if (current && value === current.id && !list.some((option) => option.value === value)) {
      list.unshift({ value: current.id, label: wardLabel(current) })
    }
    return list
  }, [items, current, value])
  return (
    <SurveySelect
      label="Ward"
      required
      placeholder="Select ward"
      options={options}
      value={value}
      disabled={disabled}
      loading={!disabled && wards.isLoading}
      error={error ?? (wards.isError ? getApiErrorMessage(wards.error, "Could not load wards.") : null)}
      onRetry={wards.isError ? () => void wards.refetch() : undefined}
      helper={
        wards.isSuccess && options.length === 0
          ? "No wards are set up for this ULB. Contact an administrator."
          : undefined
      }
      onChange={(id) => {
        const ward = items.find((item) => item.id === id)
        if (ward) onChange(ward)
      }}
    />
  )
}
