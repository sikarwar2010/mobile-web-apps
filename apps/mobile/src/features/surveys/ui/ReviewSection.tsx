import { DetailRow, ListGroup, Notice, Section, Text } from "@/components/ui"
import { formatDateTime } from "@/lib/format-date"
import { useI18n } from "@/lib/i18n"
import { spacing } from "@/theme"
import { isOpenLandPropertyUse } from "@workspace/validation"
import type { ReactNode } from "react"
import { StyleSheet, View } from "react-native"
import { formatAreaBothUnits, measureNumber, summarizeAreas } from "../lib/area-summary"
import { gpsFreshnessWarning } from "../lib/gps-freshness"
import { optionLabel } from "../lib/labels"
import { sortOwners } from "../lib/owner-mapping"
import { displayPropertyId, propertyIdPreview } from "../lib/property-identity"
import type { StepId, SurveySnapshot } from "../lib/requirements"
import { occupancyShowsTenants, summarizeRecordedRents, type OccupancyStatus } from "@workspace/validation"
import { PHOTO_TYPES, type SurveyRecord } from "../types"
import { ServerPhoto } from "./photo-image"
import { SurveyLocationMap } from "./SurveyLocationMap"

function display(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "—"
  if (typeof value === "boolean") return value ? "Yes" : "No"
  if (typeof value === "number") return String(value)
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : "—"
}

function labeled(value: string | null | undefined): string {
  return value ? optionLabel(value) : "—"
}

function toCoord(value: SurveySnapshot["latitude"]): number | null {
  if (value === null) return null
  const n = typeof value === "number" ? value : Number(value)
  return Number.isFinite(n) ? n : null
}

export function ReviewSection({
  snapshot,
  record,
  editable,
  onEdit,
}: {
  snapshot: SurveySnapshot
  record: SurveyRecord
  editable: boolean
  onEdit: (step: StepId) => void
}) {
  const { t } = useI18n()
  const edit = editable ? onEdit : undefined
  const lat = toCoord(snapshot.latitude)
  const lng = toCoord(snapshot.longitude)
  const accuracy = toCoord(snapshot.gpsAccuracyMeters)
  const areas = summarizeAreas(snapshot.propertyUse, record.floors)
  const showBuiltUp = isOpenLandPropertyUse(snapshot.propertyUse) || areas.builtUpFloorCount > 0
  const owners = sortOwners(record.coOwners)
  const freshness = gpsFreshnessWarning(snapshot.capturedAt)
  const identity = propertyIdPreview({
    ulbCode: record.ulbCode ?? record.ulb?.code,
    wardNo: record.ward?.wardNumber,
    currentWard: record.ward,
    originalWard: record.originalWard,
    storedWardNumber: record.wardNumber,
    parcelNo: snapshot.parcelNumber,
    unitNo: snapshot.unitSubNo,
    propertyUse: snapshot.propertyUse,
  })
  const propertyIdShown = displayPropertyId(identity)

  return (
    <View style={styles.stack}>
      <ReviewCard title="Survey" onEdit={edit ? () => edit("start") : undefined}>
        <DetailRow label="Assessment year" value={labeled(snapshot.assessmentYear)} />
        <DetailRow label="District" value={display(record.district?.name)} />
        <DetailRow label="ULB" value={display(record.ulb?.name)} />
        <DetailRow label="Ward" value={display(snapshot.wardLabel)} />
      </ReviewCard>
      <ReviewCard title="Property" onEdit={edit ? () => edit("property") : undefined}>
        <DetailRow label="Sector number" value={display(snapshot.sectorNo)} />
        <DetailRow label="Parcel number" value={display(snapshot.parcelNumber)} />
        <DetailRow label="Unit number" value={display(snapshot.unitSubNo)} />
        <DetailRow label="Constructed year" value={display(snapshot.constructedYear)} />
        {snapshot.propertyIdOld?.trim() ? (
          <DetailRow label="Old property number" value={display(snapshot.propertyIdOld)} />
        ) : null}
        <DetailRow label="Property ID" value={propertyIdShown} />
        <DetailRow label="Slum area" value={t(snapshot.isSlum ? "Slum area" : "Not in slum area")} />
      </ReviewCard>
      <ReviewCard title="Owner" onEdit={edit ? () => edit("owner") : undefined}>
        <DetailRow label="Respondent" value={display(snapshot.respondentName)} />
        <DetailRow label="Relationship" value={display(snapshot.relationshipWithOwner)} />
        <DetailRow label="Family members" value={display(snapshot.familySize)} />
        {owners.length === 0 ? <DetailRow label="Owner 1" value="—" /> : null}
        {owners.map((owner, index) => (
          <DetailRow
            key={owner.id}
            label={`Owner ${index + 1}`}
            value={
              [owner.name, owner.fatherOrHusbandName, owner.mobile, owner.alternateMobile]
                .filter(Boolean)
                .join(" · ") || "—"
            }
          />
        ))}
      </ReviewCard>
      <ReviewCard title="Rental & Occupancy Details" onEdit={edit ? () => edit("rental") : undefined}>
        <DetailRow
          label="Occupancy status"
          value={t(
            record.occupancyStatus === "OWNER_OCCUPIED"
              ? "Owner occupied / Not rented"
              : record.occupancyStatus === "FULLY_RENTED"
                ? "Fully rented"
                : record.occupancyStatus === "PARTIALLY_RENTED"
                  ? "Partially rented"
                  : "Not recorded"
          )}
        />
        {occupancyShowsTenants((record.occupancyStatus ?? "NOT_RECORDED") as OccupancyStatus) ? (
          <>
            {(record.rentals ?? []).map((rental) => (
              <DetailRow
                key={rental.id}
                label={rental.tenantName}
                value={rental.monthlyRent ? `₹${rental.monthlyRent}` : t("Not disclosed")}
              />
            ))}
            <DetailRow
              label="Total recorded monthly rent"
              value={
                summarizeRecordedRents((record.rentals ?? []).map((row) => row.monthlyRent)).monthlyTotal ??
                t("Not disclosed")
              }
            />
          </>
        ) : null}
      </ReviewCard>
      <ReviewCard title="Address" onEdit={edit ? () => edit("address") : undefined}>
        <DetailRow label="District" value={display(record.district?.name)} />
        <DetailRow label="City / Town (ULB)" value={display(record.ulb?.name)} />
        <DetailRow label="House number" value={display(snapshot.houseDoorNo)} />
        <DetailRow label="Locality" value={display(snapshot.locality)} />
        <DetailRow label="Colony" value={display(snapshot.colony)} />
        <DetailRow label="PIN code" value={display(snapshot.pinCode)} />
      </ReviewCard>
      <ReviewCard title="Taxation" onEdit={edit ? () => edit("taxation") : undefined}>
        <DetailRow label="Ownership type" value={labeled(snapshot.ownershipType)} />
        <DetailRow label="Property use" value={labeled(snapshot.propertyUse)} />
        <DetailRow label="Property type" value={labeled(snapshot.propertyType)} />
        <DetailRow label="Situation" value={labeled(snapshot.situation)} />
        <DetailRow label="Road type" value={labeled(snapshot.roadType)} />
        <DetailRow label="Road size tax zone" value={labeled(snapshot.taxRateZone)} />
      </ReviewCard>
      <ReviewCard title="Area" onEdit={edit ? () => edit("area") : undefined}>
        <DetailRow label="Plot area" value={formatAreaBothUnits(measureNumber(snapshot.plotAreaSqFt))} />
        <DetailRow label="Plinth area" value={formatAreaBothUnits(measureNumber(snapshot.plinthAreaSqFt))} />
        <DetailRow label="Built-up floors" value={String(areas.builtUpFloorCount)} />
        <DetailRow label="Total built-up area" value={formatAreaBothUnits(showBuiltUp ? areas.builtUpSqFt : null)} />
        <DetailRow
          label="Open land area"
          value={formatAreaBothUnits(areas.openLandFloorCount ? areas.openLandSqFt : null)}
        />
      </ReviewCard>
      <ReviewCard title="Floors" onEdit={edit ? () => edit("area") : undefined}>
        {record.floors.length === 0 ? <DetailRow label="Floors" value="—" /> : null}
        {record.floors.map((floor) => (
          <DetailRow
            key={floor.id}
            label={optionLabel(floor.floorPosition)}
            value={`${optionLabel(floor.usageFactor)} · ${floor.usageType ? optionLabel(floor.usageType) : "—"} · ${optionLabel(floor.constructionType)} · ${floor.areaSqFt === null ? "—" : `${String(floor.areaSqFt)} sq ft`}`}
          />
        ))}
      </ReviewCard>
      <ReviewCard title="Services" onEdit={edit ? () => edit("services") : undefined}>
        <DetailRow label="Water connection" value={labeled(snapshot.waterConnection)} />
        <DetailRow label="Source of water" value={labeled(snapshot.sourceOfWater)} />
        <DetailRow label="Sanitation" value={labeled(snapshot.sanitationType)} />
        <DetailRow label="Door-to-door collection" value={display(snapshot.solidWasteCollection)} />
      </ReviewCard>
      <ReviewCard title="GPS" onEdit={edit ? () => edit("gps") : undefined}>
        <DetailRow label="Latitude" value={lat !== null ? lat.toFixed(6) : "—"} />
        <DetailRow label="Longitude" value={lng !== null ? lng.toFixed(6) : "—"} />
        <DetailRow label="Accuracy" value={accuracy !== null ? `${accuracy.toFixed(2)} m` : "—"} />
        <DetailRow label="Captured" value={formatDateTime(snapshot.capturedAt)} />
      </ReviewCard>
      {freshness ? <Notice tone="warning" message={freshness} /> : null}
      {lat !== null && lng !== null ? <SurveyLocationMap latitude={lat} longitude={lng} /> : null}
      <Section
        title="Photos"
        actionLabel={edit ? "Edit" : undefined}
        onAction={edit ? () => edit("photos") : undefined}
      >
        {PHOTO_TYPES.map((type) => {
          const stored = record.photos.filter((photo) => photo.photoType === type && photo.objectKey).at(-1)
          const added = snapshot.uploadedPhotoTypes.includes(type)
          if (!stored && !added && type !== "FRONT" && type !== "SIDE") return null
          return (
            <View key={type} style={styles.photo}>
              <Text variant="label">{optionLabel(type)}</Text>
              {stored ? (
                <ServerPhoto photo={stored} />
              ) : (
                <Text variant="caption" tone={added ? "secondary" : "danger"}>
                  {t(added ? "Waiting to upload" : "Not added")}
                </Text>
              )}
            </View>
          )
        })}
      </Section>
    </View>
  )
}

function ReviewCard({ title, onEdit, children }: { title: string; onEdit?: () => void; children: ReactNode }) {
  return (
    <Section title={title} actionLabel={onEdit ? "Edit" : undefined} onAction={onEdit}>
      <ListGroup>{children}</ListGroup>
    </Section>
  )
}

const styles = StyleSheet.create({ stack: { gap: spacing.xl }, photo: { gap: spacing.xs } })
