import type { SurveyRecord, WardOption } from "../types.ts"
import type { CreateSurveyBody } from "./outbox.ts"

/** The record shown for a survey that was started offline and does not exist on the server yet. */
export function buildLocalRecord(input: {
  id: string
  body: CreateSurveyBody
  userId: string
  fullName: string
  ulbName: string
  ulbCode: string | null
  districtName: string | null
  ward: Pick<WardOption, "id" | "wardNumber" | "wardName" | "kind">
  now: string
}): SurveyRecord {
  const { id, body, userId, now, ward } = input
  return {
    ...body,
    id,
    createdById: userId,
    assignedToId: userId,
    surveyStatus: "DRAFT",
    qcStatus: "PENDING",
    serverVersion: 0,
    qcRemarks: null,
    submittedAt: null,
    rejectedAt: null,
    approvedAt: null,
    createdAt: now,
    updatedAt: now,
    floors: [],
    coOwners: [],
    rentals: [],
    photos: [],
    ulbCode: input.ulbCode,
    wardNumber: ward.wardNumber,
    ward: { id: ward.id, wardName: ward.wardName, wardNumber: ward.wardNumber, kind: ward.kind },
    ulb: { id: body.ulbId, name: input.ulbName, code: input.ulbCode },
    district: input.districtName ? { id: body.districtId, name: input.districtName } : null,
    assignedTo: { id: userId, fullName: input.fullName },
    parcelNumber: null,
    unitSubNo: null,
    sectorNo: null,
    constructedYear: null,
    isSlum: false,
    propertyIdOld: null,
    respondentName: null,
    relationshipWithOwner: null,
    mobileNumber: null,
    alternateMobile: null,
    familySize: null,
    occupancyStatus: "NOT_RECORDED",
    houseDoorNo: null,
    locality: null,
    colony: null,
    city: null,
    pinCode: null,
    ownershipType: null,
    propertyUse: null,
    propertyType: null,
    situation: null,
    roadType: null,
    taxRateZone: null,
    plotAreaSqFt: null,
    plinthAreaSqFt: null,
    waterConnection: null,
    sourceOfWater: null,
    sanitationType: null,
    solidWasteCollection: null,
    latitude: null,
    longitude: null,
    gpsAccuracyMeters: null,
    capturedAt: null,
  }
}
