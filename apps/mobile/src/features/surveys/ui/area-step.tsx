import { DetailRow, ListGroup, Section } from "@/components/ui"
import { isOpenLandPropertyUse, sqFtToSqMeter } from "@workspace/validation"
import { useEffect } from "react"
import {
  areaMeasurePatch,
  areaMeasurePatchFromPair,
  formatAreaBothUnits,
  measureNumber,
  plinthSqFtFromFloors,
  sameArea,
  summarizeAreas,
} from "../lib/area-summary"
import type { SurveyEditableFields, SurveyPatch, SurveyRecord } from "../types"
import { AreaMeasurePair } from "./area-measure-pair"
import { FieldAnchor } from "./field-anchor"
import { FloorsEditor } from "./floors-editor"

/**
 * Plot area is typed. Plinth, built-up and open-land totals are worked out from the floor rows and shown
 * as read-only figures.
 */
export function AreaStep({
  record,
  fields,
  editable,
  plotError,
  setFields,
}: {
  record: SurveyRecord
  fields: SurveyEditableFields
  editable: boolean
  plotError?: string
  setFields: (patch: SurveyPatch) => void
}) {
  const areas = summarizeAreas(fields.propertyUse, record.floors)
  const plotSqFt = measureNumber(fields.plotAreaSqFt)
  const plinthSqFt = plinthSqFtFromFloors(record.floors)
  const storedPlinth = measureNumber(fields.plinthAreaSqFt)
  useEffect(() => {
    if (!editable || sameArea(plinthSqFt, storedPlinth)) return
    setFields(areaMeasurePatch("plinth", plinthSqFt))
  }, [editable, plinthSqFt, setFields, storedPlinth])
  const showBuiltUp = areas.builtUpFloorCount > 0 || isOpenLandPropertyUse(fields.propertyUse)
  return (
    <>
      <FieldAnchor name="plotAreaSqFt">
        <Section
          title="Plot area"
          actionLabel={editable && plotSqFt !== null ? "Clear" : undefined}
          onAction={() => setFields(areaMeasurePatch("plot", null))}
        >
          <AreaMeasurePair
            sqFt={plotSqFt}
            sqMeter={plotSqFt === null ? null : (sqFtToSqMeter(plotSqFt) ?? null)}
            editable={editable}
            required
            error={plotError}
            helper="Total plot size on the ground"
            onCommit={(pair) => setFields(areaMeasurePatchFromPair("plot", pair))}
          />
        </Section>
      </FieldAnchor>
      <FieldAnchor name="floors">
        <FloorsEditor
          surveyId={record.id}
          floors={record.floors}
          editable={editable}
          mode="built-up"
          propertyUse={fields.propertyUse}
        />
      </FieldAnchor>
      <FloorsEditor
        surveyId={record.id}
        floors={record.floors}
        editable={editable}
        mode="open-land"
        propertyUse={fields.propertyUse}
      />
      <Section title="Calculated from the floors">
        <ListGroup>
          <DetailRow label="Plinth area (ground floor)" value={formatAreaBothUnits(plinthSqFt)} />
          <DetailRow label="Total built-up area" value={formatAreaBothUnits(showBuiltUp ? areas.builtUpSqFt : null)} />
          <DetailRow
            label="Total open land area"
            value={formatAreaBothUnits(areas.openLandFloorCount > 0 ? areas.openLandSqFt : null)}
          />
        </ListGroup>
      </Section>
    </>
  )
}
