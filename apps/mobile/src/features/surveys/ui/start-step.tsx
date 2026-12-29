import { DetailRow, ListGroup, Text } from "@/components/ui"
import { useI18n } from "@/lib/i18n"
import { padUlbCode } from "@workspace/validation"
import { optionLabel } from "../lib/labels"
import type { SurveyEditableFields, SurveyPatch, SurveyRecord } from "../types"
import { WardField, wardLabel } from "./ward-field"

/** What the survey was started with. Only the ward can change, and only for surveyors who cover the whole ULB. */
export function StartStep({
  record,
  fields,
  editable,
  canPickWard,
  propertyIdLabel,
  propertyIdHint,
  setFields,
}: {
  record: SurveyRecord
  fields: SurveyEditableFields
  editable: boolean
  canPickWard: boolean
  propertyIdLabel: string
  propertyIdHint: string
  setFields: (patch: SurveyPatch) => void
}) {
  const { t } = useI18n()
  return (
    <>
      <ListGroup>
        <DetailRow label="Assessment year" value={optionLabel(fields.assessmentYear)} />
        <DetailRow label="District" value={record.district?.name} />
        <DetailRow label="City / Town (ULB)" value={record.ulb?.name} />
        <DetailRow label="ULB code" value={padUlbCode((record.ulbCode ?? record.ulb?.code ?? "").trim())} />
        {canPickWard ? null : <DetailRow label="Ward" value={record.ward ? wardLabel(record.ward) : null} />}
        <DetailRow label="Property ID" value={propertyIdLabel} />
      </ListGroup>
      <Text variant="caption" tone="secondary">
        {t(propertyIdHint)}
      </Text>
      {canPickWard ? (
        <WardField
          ulbId={record.ulbId}
          value={fields.wardId || null}
          current={record.ward}
          disabled={!editable}
          onChange={(ward) => setFields({ wardId: ward.id })}
        />
      ) : null}
    </>
  )
}
