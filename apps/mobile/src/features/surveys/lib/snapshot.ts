import type { QueuedPhoto } from "../offline/outbox.ts"
import type { SurveyEditableFields, SurveyRecord } from "../types.ts"
import { propertyIdPreview } from "./property-identity.ts"
import type { SurveySnapshot } from "./requirements.ts"

/** Merges the record, the fields being edited and photos waiting to upload into what the rules evaluate. */
export function surveySnapshot(
  record: SurveyRecord,
  fields: SurveyEditableFields,
  queuedPhotos: readonly QueuedPhoto[] = []
): SurveySnapshot {
  const preview = propertyIdPreview({
    ulbCode: record.ulbCode ?? record.ulb?.code,
    wardNo: record.ward?.wardNumber,
    currentWard: record.ward,
    originalWard: record.originalWard,
    storedWardNumber: record.wardNumber,
    parcelNo: fields.parcelNumber,
    unitNo: fields.unitSubNo,
    propertyUse: fields.propertyUse,
  })
  return {
    ...fields,
    propertyId: preview.isComplete ? (preview.value ?? fields.propertyId) : fields.propertyId,
    wardLabel: record.ward ? `${record.ward.wardNumber} · ${record.ward.wardName}` : null,
    floorCount: record.floors.length,
    coOwnerCount: record.coOwners.length,
    owners: record.coOwners.map((owner) => ({
      name: owner.name,
      fatherOrHusbandName: owner.fatherOrHusbandName,
      mobile: owner.mobile,
      alternateMobile: owner.alternateMobile,
    })),
    uploadedPhotoTypes: [
      ...record.photos.filter((photo) => photo.objectKey).map((photo) => photo.photoType),
      ...queuedPhotos.map((photo) => photo.photoType),
    ],
  }
}
