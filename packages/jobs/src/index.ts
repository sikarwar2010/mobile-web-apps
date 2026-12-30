export const JOB_QUEUE_NAMES = {
  imports: "imports",
  exports: "exports",
  storageCleanup: "storage-cleanup",
  imageMigration: "image-migration",
} as const

export const JOB_NAMES = {
  processImport: "process-import",
  processExport: "process-export",
  deleteObjects: "delete-objects",
  migrateImages: "migrate-images",
} as const

export type JobQueueName = (typeof JOB_QUEUE_NAMES)[keyof typeof JOB_QUEUE_NAMES]

export type ExportFormat = "json" | "xlsx" | "csv" | "pdf"

export type ExportReportType =
  | "surveys"
  | "ward"
  | "ulb"
  | "district"
  | "summary"
  | "convex_full"
  | "survey_data"
  | "district_ward_zip"
  | "nagar_panchayat"
  | "qc_final"
  | "demand_notices"

export interface TenantRolePayload {
  id: string
  roleId: string
  roleName: string
  permissions: string[]
  stateId: string | null
  districtId: string | null
  ulbId: string | null
  wardId: string | null
  isActive: boolean
}

export interface ExportFiltersPayload {
  surveyStatus?: string
  qcStatus?: string
  stateId?: string
  districtId?: string
  ulbId?: string
  wardId?: string
  surveyorId?: string
  search?: string
  dateFrom?: string
  dateTo?: string
  selectedIds?: string[]
  assessmentYearId?: string
}

export interface StoredObjectRef {
  bucket?: string
  objectKey: string
  storageProvider?: "S3" | "MINIO"
}

export interface ImportJobPayload extends StoredObjectRef {
  jobId: string
  createdById: string
  originalName: string
  mimeType?: string
  sizeBytes: number
  tenantRoles: TenantRolePayload[]
  /** Optional import destination selected in the UI. Rows outside this geo are rejected. */
  selectedGeo?: {
    stateId?: string
    districtId?: string
    ulbId?: string
    wardId?: string
  }
  resumeFromCheckpoint?: boolean
  /** When true, only re-process rows listed in failedPropertyIds / failedLocalIds. */
  retryFailedOnly?: boolean
  failedPropertyIds?: string[]
  failedLocalIds?: string[]
  failedRows?: number[]
}

export interface ExportJobPayload {
  jobId: string
  createdById: string
  format: ExportFormat
  reportType: ExportReportType
  filters: ExportFiltersPayload
  tenantRoles: TenantRolePayload[]
  /** Survey Data / QC Final: enable Excel AutoFilter on the header row. Default false. */
  enableAutoFilter?: boolean
}

export interface StorageCleanupPayload {
  objectKeys: string[]
  bucket?: string
  reason?: string
}

export interface ImageMigrationPayload {
  /** When set, increments import job photo success/failure counters. Omit for export-time ensure. */
  importJobId?: string
  surveyId: string
  photoId: string
  sourceUrl: string
  photoType: string
  createdById?: string
}
