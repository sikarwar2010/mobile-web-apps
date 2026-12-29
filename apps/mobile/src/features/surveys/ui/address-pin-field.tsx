import { getApiErrorMessage } from "@/services/api/client"
import { useMemo } from "react"
import { useUlbPinCodes } from "../hooks/queries"
import { pinCodeOptions } from "../lib/pin-code-options"
import type { SurveyPatch } from "../types"
import { SurveySelect } from "./SurveySelect"

const EMPTY_PIN_CATALOG = "No PIN codes are registered for this ULB. Ask an administrator to add them."

type Props = {
  ulbId: string
  pinCode: string | null
  editable: boolean
  fieldError?: string
  setFields: (patch: SurveyPatch) => void
}

/** Address PIN picker. Options come from the ULB catalog. */
export function AddressPinField({ ulbId, pinCode, editable, fieldError, setFields }: Props) {
  const pinQuery = useUlbPinCodes(ulbId)
  const codes = useMemo(() => (pinQuery.data ?? []).map((item) => item.code), [pinQuery.data])
  const options = useMemo(() => pinCodeOptions(codes, pinCode), [codes, pinCode])
  const catalogEmpty = pinQuery.isSuccess && codes.length === 0
  return (
    <SurveySelect
      label="PIN code"
      placeholder="Select PIN code"
      required
      options={options}
      value={pinCode}
      loading={pinQuery.isLoading}
      error={pinQuery.isError ? getApiErrorMessage(pinQuery.error, "Could not load PIN codes") : fieldError}
      onRetry={pinQuery.isError ? () => void pinQuery.refetch() : undefined}
      helper={catalogEmpty ? EMPTY_PIN_CATALOG : undefined}
      disabled={!editable || options.length === 0}
      onChange={(next) => {
        if (next) setFields({ pinCode: next })
      }}
    />
  )
}
