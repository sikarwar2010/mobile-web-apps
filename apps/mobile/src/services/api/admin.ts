import type { FieldMetrics, SurveyStatus } from "@/features/surveys/types"
import type { TenantRole } from "@/types/user"
import { apiDelete, apiGet, apiPatch, apiPost, toQuery } from "./client"
import type { PageResult } from "./notifications"

export type GeoStatus = "ACTIVE" | "DISABLED" | "ARCHIVED"

export type AdminUser = {
  id: string
  email: string
  phone: string | null
  fullName: string
  isActive: boolean
  requestedRole: string | null
  lastLoginAt: string | null
  createdAt: string
  tenantRoles: TenantRole[]
}

export type UserStats = {
  total: number
  active: number
  disabled: number
  pending: number
  surveyors: number
  supervisors: number
  qcSupervisors: number
  admins: number
}

export type UserListParams = { search?: string; roleName?: string; isActive?: boolean; page: number; limit?: number }

export function listUsers(params: UserListParams, signal?: AbortSignal): Promise<PageResult<AdminUser>> {
  const { isActive, ...rest } = params
  return apiGet(
    `/users${toQuery({ limit: 20, ...rest, isActive: isActive === undefined ? undefined : String(isActive) })}`,
    signal
  )
}

export function getUserStats(): Promise<UserStats> {
  return apiGet("/users/stats")
}

export function getUser(id: string): Promise<AdminUser> {
  return apiGet(`/users/${encodeURIComponent(id)}`)
}

export function updateUser(
  id: string,
  body: { fullName?: string; phone?: string | null; isActive?: boolean }
): Promise<unknown> {
  return apiPatch(`/users/${encodeURIComponent(id)}`, body)
}

export type Allotment = { stateId: string; districtId: string; ulbId: string; wardId?: string }

/** Replaces every active role the user holds. */
export function assignRole(body: { userId: string; roleId: string; allotments?: Allotment[] }): Promise<unknown> {
  return apiPost("/users/tenant-roles/assign", body)
}

export function listRoles(): Promise<PageResult<{ id: string; name: string }>> {
  return apiGet(`/roles${toQuery({ limit: 100 })}`)
}

export type GeoUlb = {
  id: string
  name: string
  code: string
  ulbType: "MUNICIPAL_COUNCIL" | "TOWN_PANCHAYAT"
  status: GeoStatus
  parentId: string
  counts: { wards: number; geographicWards: number }
}
export type GeoDistrict = {
  id: string
  name: string
  code: string
  status: GeoStatus
  parentId: string
  counts: { ulbs: number }
  children: GeoUlb[]
}
export type GeoState = { id: string; name: string; code: string; status: GeoStatus; children: GeoDistrict[] }
export type GeoWard = {
  id: string
  name: string
  wardNumber: string
  kind: "GEOGRAPHIC" | "ZERO"
  status: GeoStatus
  parentId: string
}

export function getGeographyTree(): Promise<GeoState[]> {
  return apiGet("/configuration/geography/tree")
}

export function listGeographyWards(ulbId: string): Promise<GeoWard[]> {
  return apiGet(`/configuration/geography/ulbs/${encodeURIComponent(ulbId)}/wards`)
}

type GeoKind = "districts" | "ulbs" | "wards"

export function saveGeography(kind: GeoKind, id: string | null, body: Record<string, string>): Promise<unknown> {
  return id ? apiPatch(`/${kind}/${encodeURIComponent(id)}`, body) : apiPost(`/${kind}`, body)
}

export function addPinCode(ulbId: string, code: string): Promise<unknown> {
  return apiPost(`/ulbs/${encodeURIComponent(ulbId)}/pin-codes`, { code })
}

export function removePinCode(ulbId: string, id: string): Promise<unknown> {
  return apiDelete(`/ulbs/${encodeURIComponent(ulbId)}/pin-codes/${encodeURIComponent(id)}`)
}

export type CatalogCategory = { id: string; code: string; name: string; _count: { entries: number } }
export type CatalogEntry = {
  id: string
  code: string
  name: string
  description: string | null
  status: GeoStatus
  sortOrder: number
}

export function listCategories(): Promise<CatalogCategory[]> {
  return apiGet("/configuration/categories")
}

export function listCategoryEntries(code: string): Promise<PageResult<CatalogEntry>> {
  return apiGet(`/configuration/categories/${encodeURIComponent(code)}/entries${toQuery({ limit: 200 })}`)
}

export function createCatalogEntry(body: {
  categoryCode: string
  code: string
  name: string
  description?: string
}): Promise<unknown> {
  return apiPost("/configuration/entries", body)
}

export function updateCatalogEntry(
  id: string,
  body: { name?: string; description?: string; status?: GeoStatus }
): Promise<unknown> {
  return apiPatch(`/configuration/entries/${encodeURIComponent(id)}`, body)
}

export type DashboardSummary = {
  total: number
  byStatus: Partial<Record<SurveyStatus, number>>
  buckets: FieldMetrics["totals"]
  today: { created: number; submitted: number }
}

export function getDashboardSummary(): Promise<DashboardSummary> {
  return apiGet("/dashboard/summary")
}

export type AreaKpis = {
  totalProperties: number
  draftSurveys: number
  submittedSurveys: number
  qcApproved: number
  returned: number
  submittedToday: number
}
export type WardReport = {
  wardId: string
  wardName: string
  wardNumber: string
  totalProperties: number
  draft: number
  submitted: number
  qcApproved: number
  returned: number
  activeSurveyors: number
}

export function getAreaKpis(params: { districtId?: string; ulbId?: string }): Promise<AreaKpis> {
  return apiGet(`/command-center/kpis${toQuery(params)}`)
}

export function getWardReport(ulbId: string): Promise<WardReport[]> {
  return apiGet(`/command-center/wards${toQuery({ ulbId })}`)
}
