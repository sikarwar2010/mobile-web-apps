import type {
  AssessmentYear,
  ConstructionType,
  CursorPage,
  FieldMetrics,
  FloorPosition,
  PhotoType,
  QcStatus,
  SurveyCoOwner,
  SurveyFloor,
  SurveyPatch,
  SurveyPhoto,
  SurveyRecord,
  SurveyRental,
  SurveyStatus,
  UsageFactor,
  UsageType,
  WardOption,
} from "@/features/surveys/types"
import { File } from "expo-file-system"
import { apiDelete, apiGet, apiPatch, apiPost, apiPostForm, apiPutForm, toQuery } from "./client"

export type SurveyListParams = {
  surveyStatus?: SurveyStatus
  qcStatus?: QcStatus
  wardId?: string
  surveyorId?: string
  search?: string
  /** Inclusive createdAt lower bound (ISO). Matches field-metrics local midnight. */
  dateFrom?: string
  cursor?: string | null
  limit?: number
}

/** Cursor-paginated, tenant-scoped list (existing `GET /surveys`). */
export function listSurveys(params: SurveyListParams, signal?: AbortSignal): Promise<CursorPage<SurveyRecord>> {
  return apiGet(
    `/surveys${toQuery({
      cursorPagination: "true",
      sortBy: "createdAt",
      sortOrder: "desc",
      limit: params.limit ?? 20,
      cursor: params.cursor,
      surveyStatus: params.surveyStatus,
      qcStatus: params.qcStatus,
      wardId: params.wardId,
      surveyorId: params.surveyorId,
      search: params.search,
      dateFrom: params.dateFrom,
    })}`,
    signal
  )
}

export function getSurveyRecord(id: string): Promise<SurveyRecord> {
  return apiGet(`/surveys/${encodeURIComponent(id)}/record`)
}

export function getFieldMetrics(scope: "self" | "team", todayStart: string): Promise<FieldMetrics> {
  return apiGet(`/surveys/field-metrics${toQuery({ scope, todayStart })}`)
}

export type CreateSurveyInput = {
  stateId: string
  districtId: string
  ulbId: string
  wardId: string
  propertyId: string
  assessmentYear: AssessmentYear
}

export function createSurvey(input: CreateSurveyInput): Promise<SurveyRecord> {
  return apiPost("/surveys", input)
}

export async function patchSurvey(id: string, patch: SurveyPatch): Promise<SurveyRecord> {
  const { getOrCreateEditSessionId } = await import("@/features/surveys/lib/edit-session")
  const operationId = patch.operationId ?? (await getOrCreateEditSessionId(id))
  return apiPatch(`/surveys/${encodeURIComponent(id)}`, { ...patch, operationId, source: "MOBILE" })
}

export function completeSurveyEditSession(id: string, operationId: string): Promise<{ written: boolean }> {
  return apiPost(`/surveys/${encodeURIComponent(id)}/edit-sessions/complete`, {
    operationId,
    source: "MOBILE",
  })
}

export function submitSurvey(id: string): Promise<SurveyRecord> {
  return apiPost(`/surveys/${encodeURIComponent(id)}/submit`)
}

export function reopenSurvey(id: string): Promise<SurveyRecord> {
  return apiPost(`/surveys/${encodeURIComponent(id)}/reopen`)
}

export type SurveyHistoryRow = {
  when: string
  action: string
  actor: string | null
  role: string | null
  details: string | null
  source?: string | null
  reason?: string | null
}

export async function getSurveyAuditHistory(id: string): Promise<SurveyHistoryRow[]> {
  const data = await apiGet<SurveyHistoryRow[] | { items: SurveyHistoryRow[] }>(
    `/surveys/${encodeURIComponent(id)}/audit-history`
  )
  return Array.isArray(data) ? data : (data.items ?? [])
}

export function approveSurvey(id: string): Promise<SurveyRecord> {
  return apiPost(`/surveys/${encodeURIComponent(id)}/approve`)
}

export type CorrectionInput = { section: string; field?: string; reason: string; note?: string }

export function rejectSurvey(
  id: string,
  body: { qcRemarks: string; corrections?: CorrectionInput[] }
): Promise<SurveyRecord> {
  return apiPost(`/surveys/${encodeURIComponent(id)}/reject`, body)
}

export function assignSurvey(id: string, assigneeId: string): Promise<SurveyRecord> {
  return apiPost(`/surveys/${encodeURIComponent(id)}/assign`, { assigneeId })
}

export type CreateFloorInput = {
  surveyId: string
  floorPosition: FloorPosition
  usageFactor: UsageFactor
  usageType?: UsageType
  constructionType: ConstructionType
  areaSqFt?: number
}

export function createFloor(input: CreateFloorInput): Promise<SurveyFloor> {
  return apiPost("/floors", input)
}

export function updateFloor(id: string, input: Omit<CreateFloorInput, "surveyId">): Promise<SurveyFloor> {
  return apiPatch(`/floors/${encodeURIComponent(id)}`, input)
}

export function deleteFloor(id: string): Promise<unknown> {
  return apiDelete(`/floors/${encodeURIComponent(id)}`)
}

export type CoOwnerWrite = {
  name: string
  fatherOrHusbandName?: string | null
  mobile?: string | null
  alternateMobile?: string | null
}

export type CreateCoOwnerInput = CoOwnerWrite & {
  surveyId: string
}

export function createCoOwner(input: CreateCoOwnerInput): Promise<SurveyCoOwner> {
  return apiPost("/coowners", input)
}

export function updateCoOwner(id: string, input: CoOwnerWrite): Promise<SurveyCoOwner> {
  return apiPatch(`/coowners/${encodeURIComponent(id)}`, input)
}

export function deleteCoOwner(id: string): Promise<unknown> {
  return apiDelete(`/coowners/${encodeURIComponent(id)}`)
}

export type RentalWrite = {
  tenantName: string
  monthlyRent?: string | null
  rentedPortion?: string | null
  floorId?: string | null
  tenantMobile?: string | null
  tenancyStartDate?: string | null
  remarks?: string | null
}

export type CreateSurveyRentalInput = RentalWrite & {
  surveyId: string
}

export async function createSurveyRental(input: CreateSurveyRentalInput): Promise<SurveyRental> {
  const { getOrCreateEditSessionId } = await import("@/features/surveys/lib/edit-session")
  const operationId = await getOrCreateEditSessionId(input.surveyId)
  return apiPost("/survey-rentals", { ...input, operationId })
}

export async function updateSurveyRental(id: string, input: RentalWrite): Promise<SurveyRental> {
  return apiPatch(`/survey-rentals/${encodeURIComponent(id)}`, input)
}

export async function deleteSurveyRental(id: string, surveyId?: string): Promise<unknown> {
  if (!surveyId) return apiDelete(`/survey-rentals/${encodeURIComponent(id)}`)
  const { getOrCreateEditSessionId } = await import("@/features/surveys/lib/edit-session")
  const operationId = await getOrCreateEditSessionId(surveyId)
  return apiDelete(`/survey-rentals/${encodeURIComponent(id)}?operationId=${encodeURIComponent(operationId)}`)
}

export type UploadPhotoInput = {
  surveyId: string
  photoType: PhotoType
  uri: string
  width?: number
  height?: number
  capturedAt: string
}

function appendPhotoFile(form: FormData, input: UploadPhotoInput, includeSurveyId: boolean): void {
  form.append("file", new File(input.uri))
  if (includeSurveyId) form.append("surveyId", input.surveyId)
  form.append("photoType", input.photoType)
  form.append("capturedAt", input.capturedAt)
  if (input.width) form.append("width", String(Math.round(input.width)))
  if (input.height) form.append("height", String(Math.round(input.height)))
}

/** `POST /photos/upload` stores the object in MinIO/S3 and returns the Photo row with its `objectKey`. */
export function uploadSurveyPhoto(input: UploadPhotoInput): Promise<SurveyPhoto> {
  const form = new FormData()
  appendPhotoFile(form, input, true)
  return apiPostForm("/photos/upload", form)
}

/** `PUT /photos/:id/replace` updates the existing photo row. Use this for retakes. */
export function replaceSurveyPhoto(photoId: string, input: UploadPhotoInput): Promise<SurveyPhoto> {
  const form = new FormData()
  appendPhotoFile(form, input, false)
  return apiPutForm(`/photos/${encodeURIComponent(photoId)}/replace`, form)
}

export function deleteSurveyPhoto(id: string): Promise<unknown> {
  return apiDelete(`/photos/${encodeURIComponent(id)}`)
}

export function photoFilePath(id: string): string {
  return `/photos/${encodeURIComponent(id)}/file`
}

/** Every ward of the ULB. The endpoint returns at most 100 per page, and larger ULBs exceed that. */
export async function listWards(ulbId: string): Promise<{ items: WardOption[] }> {
  const items: WardOption[] = []
  for (let page = 1; page <= 20; page += 1) {
    const result = await apiGet<{ items: WardOption[]; meta?: { totalPages?: number } }>(
      `/wards${toQuery({ ulbId, limit: 100, page, sortBy: "wardNumber", sortOrder: "asc" })}`
    )
    items.push(...result.items)
    if (page >= (result.meta?.totalPages ?? 1)) break
  }
  return { items }
}

export type UlbPinCodeItem = {
  id: string
  code: string
}

/** Postal codes registered for a ULB (`GET /ulbs/:id/pin-codes`). */
export function listUlbPinCodes(ulbId: string): Promise<UlbPinCodeItem[]> {
  return apiGet(`/ulbs/${encodeURIComponent(ulbId)}/pin-codes`)
}
