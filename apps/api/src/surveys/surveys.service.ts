import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common"
import { ConfigService } from "@nestjs/config"
import { ExportFormat, JobStatus, PhotoType, SurveyStatus } from "@workspace/database"
import {
  collectSurveySubmitIssues,
  formatPropertyId,
  isNewPropertyIdFormat,
  isZeroWardKind,
  resolvePropertyWardNumber,
} from "@workspace/validation"
import { PERMISSIONS } from "../common/constants/permissions.js"
import type { AuthenticatedUser } from "../common/interfaces/authenticated-user.interface.js"
import {
  assertActiveSurveyIdentityAvailable,
  isPrismaUniqueConflict,
  surveyIdentityConflictMessage,
} from "../common/utils/survey-identity.util.js"
import {
  isGeoInScope,
  resolveTenantScope,
  userHasAdminRole,
  userHasPermissionInTenant,
} from "../common/utils/tenant-scope.util.js"
import { JobsService } from "../jobs/jobs.service.js"
import { PrismaService } from "../prisma/prisma.service.js"
import { StorageService } from "../storage/storage.service.js"
import type {
  BulkExportSurveysDto,
  BulkRejectSurveysDto,
  BulkSurveyIdsDto,
  CreateSurveyDto,
  FieldMetricsQueryDto,
  RejectSurveyDto,
  SurveyQueryDto,
  UpdateSurveyDto,
  WardStatsQueryDto,
} from "./dto/survey.dto.js"
import { buildFieldMetrics, resolveTodayStart } from "./field-metrics.js"
import { buildQcRemarkRows, correctionsAuditValue } from "./qc-remarks.js"
import {
  buildSurveyAuditHistoryFromSources,
  collectAuditActorLookupKeys,
  readLegacyActorClerkId,
  readLegacyActorEmail,
} from "./survey-audit-history.js"
import { refreshSurveyPhotoUrls } from "./survey-photo-urls.js"
import { mapSurveyToDetailsDto } from "./survey-view.mapper.js"
import { SurveysRepository } from "./surveys.repository.js"

const EDITABLE: SurveyStatus[] = ["DRAFT", "IN_PROGRESS", "REOPENED"]

type BulkItemResult = { id: string; reason: string }

/**
 * Canonical Property ID for field-survey PATCH updates.
 * Parcel may be 1–5 digits and unit 1–3 digits; formatPropertyId pads them
 * (74 → 00074, 1 → 001). Longer values are rejected, not truncated.
 * The use letter comes only from PROPERTY_USE_CODES.
 */
export function canonicalFieldPropertyId(input: {
  ulbCode: string
  wardNo: string
  parcelNo: string
  unitNo: string
  propertyUse: string
}): string | undefined {
  const parcelNo = input.parcelNo.trim()
  const unitNo = input.unitNo.trim()
  if (!/^\d{1,5}$/.test(parcelNo) || !/^\d{1,3}$/.test(unitNo)) return undefined
  return formatPropertyId({
    ulbCode: input.ulbCode,
    wardNo: input.wardNo,
    parcelNo,
    unitNo,
    propertyUse: input.propertyUse,
  })
}

@Injectable()
export class SurveysService {
  private readonly logger = new Logger(SurveysService.name)

  constructor(
    private readonly surveysRepository: SurveysRepository,
    private readonly prisma: PrismaService,
    private readonly jobsService: JobsService,
    private readonly storageService: StorageService,
    private readonly config: ConfigService
  ) {}

  findAll(query: SurveyQueryDto, user: AuthenticatedUser) {
    return this.surveysRepository.findAll(query, user)
  }

  wardCommandStats(query: WardStatsQueryDto, user: AuthenticatedUser) {
    return this.surveysRepository.wardCommandStats(user, {
      limit: query.limit,
      districtId: query.districtId,
      ulbId: query.ulbId,
    })
  }

  findById(id: string, user: AuthenticatedUser) {
    return this.surveysRepository.findById(id, user)
  }

  /** Raw editable survey (enum values, child rows, QC remark thread) for field clients. Tenant-scoped. */
  async getSurveyRecord(id: string, user: AuthenticatedUser) {
    const survey = await this.surveysRepository.findById(id, user)
    return this.ensureFormulaPropertyId(survey)
  }

  async fieldMetrics(query: FieldMetricsQueryDto, user: AuthenticatedUser) {
    const scope = query.scope ?? "self"
    if (scope === "team") {
      const canSeeTeam = user.tenantRoles.some(
        r =>
          r.isActive &&
          (r.permissions.includes(PERMISSIONS.SURVEY_ASSIGN) || r.permissions.includes(PERMISSIONS.SURVEY_APPROVE))
      )
      if (!canSeeTeam) {
        throw new ForbiddenException("Team metrics require survey:assign or survey:approve")
      }
    }
    const todayStart = resolveTodayStart(query.todayStart)
    const data = await this.surveysRepository.fieldMetrics(user, { scope, todayStart })
    return buildFieldMetrics({ scope, todayStart, ...data })
  }

  async getSurveyDetails(idOrPropertyId: string, user: AuthenticatedUser) {
    let survey = await this.surveysRepository.findById(idOrPropertyId, user)
    survey = await this.ensureFormulaPropertyId(survey)
    const detail = mapSurveyToDetailsDto(survey)
    const canSeeTenantContact =
      userHasPermissionInTenant(user, "survey:update", survey) ||
      userHasPermissionInTenant(user, "survey:approve", survey)
    if (!canSeeTenantContact) {
      detail.rentals = detail.rentals.map(row => ({ ...row, tenantMobile: null }))
    }
    return refreshSurveyPhotoUrls(this.storageService, detail, survey.photos, this.logger)
  }

  /**
   * Replace non-formula Property IDs (TEMP-*, LS_*, etc.) with the canonical formula when
   * ULB/Ward/Parcel/Unit/Use are present. Skips already-valid formula IDs. On unique conflict,
   * keeps the stored ID (does not change PK / localId / FKs).
   */
  async ensureFormulaPropertyId<
    T extends {
      id: string
      propertyId: string
      ulbCode: string | null
      wardNumber: string | null
      parcelNumber: string | null
      unitSubNo: string | null
      propertyUse: string | null
      ulb?: { code?: string | null } | null
      ward?: { wardNumber?: string | null; kind?: string | null } | null
      originalWard?: { wardNumber?: string | null } | null
    },
  >(survey: T): Promise<T> {
    if (isNewPropertyIdFormat(survey.propertyId)) return survey

    const ulbCode = (survey.ulbCode?.trim() || survey.ulb?.code?.trim() || "").trim()
    const wardNo = resolvePropertyWardNumber({
      currentWard: survey.ward,
      originalWard: survey.originalWard,
      storedWardNumber: survey.wardNumber,
    })
    if (isZeroWardKind(survey.ward?.kind) && !wardNo) return survey
    const parcelNo = (survey.parcelNumber ?? "").trim()
    const unitNo = (survey.unitSubNo ?? "").trim()
    const propertyUse = (survey.propertyUse ?? "").trim()
    if (!ulbCode || !wardNo || !parcelNo || !unitNo || !propertyUse) {
      return survey
    }

    const derived = formatPropertyId({
      ulbCode,
      wardNo,
      parcelNo,
      unitNo,
      propertyUse,
    })
    if (!derived || derived === survey.propertyId) return survey

    try {
      await this.prisma.db.survey.update({
        where: { id: survey.id },
        data: { propertyId: derived },
      })
      return { ...survey, propertyId: derived }
    } catch (err) {
      if (isPrismaUniqueConflict(err)) {
        this.logger.warn(`Could not upgrade propertyId for survey=${survey.id} to ${derived}: unique conflict`)
      } else {
        this.logger.warn(`Could not upgrade propertyId for survey=${survey.id}: ${String(err)}`)
      }
      return survey
    }
  }

  async getAuditHistory(idOrPropertyId: string, user: AuthenticatedUser) {
    const survey = await this.surveysRepository.findById(idOrPropertyId, user)
    const audits = await this.surveysRepository.listAudits(survey.id)
    const legacySurveyId =
      "legacySurveyId" in survey && typeof survey.legacySurveyId === "string" ? survey.legacySurveyId : null

    let legacyEvents: Array<{
      eventId: string
      action: string
      occurredAt: Date
      createdAt: Date
      actorId: string | null
      resourceId: string | null
      metadata: unknown
    }> = []
    try {
      const resourceIds = [legacySurveyId, survey.id].filter((id): id is string => Boolean(id))
      if (resourceIds.length > 0) {
        legacyEvents = await this.prisma.db.auditEvent.findMany({
          where: { resourceId: { in: resourceIds } },
          orderBy: { occurredAt: "desc" },
          take: 500,
          select: {
            eventId: true,
            action: true,
            occurredAt: true,
            createdAt: true,
            actorId: true,
            resourceId: true,
            metadata: true,
          },
        })
      }
    } catch (err) {
      this.logger.warn(`audit_events lookup failed for survey=${survey.id}: ${String(err)}`)
      legacyEvents = []
    }

    const mappedAudits = audits.map(a => ({
      id: "id" in a ? String((a as { id: string }).id) : undefined,
      action: a.action,
      changedAt: a.changedAt,
      changer: a.changer,
      actorDisplayName:
        "actorDisplayName" in a ? ((a as { actorDisplayName?: string | null }).actorDisplayName ?? null) : null,
      actorRole: "actorRole" in a ? ((a as { actorRole?: string | null }).actorRole ?? null) : null,
      details: "details" in a ? ((a as { details?: string | null }).details ?? null) : null,
      sourceEventId: "sourceEventId" in a ? ((a as { sourceEventId?: string | null }).sourceEventId ?? null) : null,
      eventType: "eventType" in a ? ((a as { eventType?: string | null }).eventType ?? null) : null,
      source: "source" in a ? ((a as { source?: string | null }).source ?? null) : null,
      previousStatus: "previousStatus" in a ? ((a as { previousStatus?: string | null }).previousStatus ?? null) : null,
      newStatus: "newStatus" in a ? ((a as { newStatus?: string | null }).newStatus ?? null) : null,
      oldValue: "oldValue" in a ? (a as { oldValue?: unknown }).oldValue : null,
      newValue: "newValue" in a ? (a as { newValue?: unknown }).newValue : null,
    }))

    const resolveActorName = await this.buildAuditActorNameResolver(legacyEvents)
    const systemUserId = await this.resolveEtlSystemUserId()
    const createdByIsSystem = Boolean(systemUserId && survey.createdById === systemUserId)
    const assignedToIsSystem = Boolean(systemUserId && survey.assignedToId === systemUserId)

    const creatorName = createdByIsSystem ? null : (survey.createdBy?.fullName ?? null)
    const surveyorName = assignedToIsSystem ? creatorName : (survey.assignedTo?.fullName ?? creatorName)

    const rows = buildSurveyAuditHistoryFromSources({
      propertyId: survey.propertyId,
      legacyEvents,
      audits: mappedAudits,
      resolveActorName,
      lifecycle: {
        rowCreatedAt: survey.createdAt,
        capturedAt: "capturedAt" in survey ? survey.capturedAt : null,
        clientUpdatedAt: "clientUpdatedAt" in survey ? survey.clientUpdatedAt : null,
        submittedAt: survey.submittedAt,
        approvedAt: survey.approvedAt,
        rejectedAt: survey.rejectedAt,
        creatorName,
        surveyorName,
      },
    })
    return rows
  }

  async getAuditHistoryPage(
    idOrPropertyId: string,
    user: AuthenticatedUser,
    query: { page?: number; limit?: number; eventType?: string }
  ) {
    const rows = await this.getAuditHistory(idOrPropertyId, user)
    const filtered = query.eventType
      ? rows.filter(row => row.eventType === query.eventType || row.action === query.eventType)
      : rows
    const page = query.page ?? 1
    const limit = query.limit ?? 20
    const start = (page - 1) * limit
    return {
      items: filtered.slice(start, start + limit),
      meta: {
        total: filtered.length,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(filtered.length / limit)),
      },
    }
  }

  async completeEditSession(id: string, dto: { operationId: string; source?: string }, user: AuthenticatedUser) {
    const survey = await this.surveysRepository.findById(id, user)
    const { completeEditSession } = await import("./survey-edit-session.js")
    return this.prisma.db.$transaction(async tx => {
      return completeEditSession(tx, {
        surveyId: survey.id,
        operationId: dto.operationId,
        user,
        source: dto.source === "MOBILE" || dto.source === "WEB" || dto.source === "IMPORT" ? dto.source : "SYSTEM",
        surveyStatus: survey.surveyStatus,
      })
    })
  }

  async completeOpenEditSessions(id: string, user: AuthenticatedUser, surveyStatus: string) {
    const { completeIdleOrOpenSessions } = await import("./survey-edit-session.js")
    await this.prisma.db.$transaction(async tx => {
      await completeIdleOrOpenSessions(tx, {
        surveyId: id,
        user,
        surveyStatus,
      })
    })
  }

  /**
   * Batch-resolve Nest Users (Clerk sync) for audit_events missing metadata.actorName.
   * Prefer clerkUserId, then email.
   */
  private async buildAuditActorNameResolver(
    legacyEvents: Array<{ metadata: unknown }>
  ): Promise<((event: { metadata: unknown }) => string | null) | undefined> {
    const keys = collectAuditActorLookupKeys(legacyEvents as never)
    if (keys.clerkIds.length === 0 && keys.emails.length === 0) return undefined

    const users = await this.prisma.db.user.findMany({
      where: {
        OR: [
          ...(keys.clerkIds.length > 0 ? [{ clerkUserId: { in: keys.clerkIds } }] : []),
          ...(keys.emails.length > 0 ? [{ email: { in: keys.emails, mode: "insensitive" as const } }] : []),
        ],
      },
      select: { fullName: true, clerkUserId: true, email: true },
    })

    const byClerk = new Map(users.filter(u => u.clerkUserId).map(u => [u.clerkUserId, u.fullName]))
    const byEmail = new Map(users.filter(u => u.email).map(u => [u.email.toLowerCase(), u.fullName]))

    return event => {
      const clerkId = readLegacyActorClerkId(event.metadata)
      if (clerkId && byClerk.has(clerkId)) return byClerk.get(clerkId) ?? null
      const email = readLegacyActorEmail(event.metadata)
      if (email && byEmail.has(email.toLowerCase())) return byEmail.get(email.toLowerCase()) ?? null
      return null
    }
  }

  /** Historical audit actor fallback: optional ETL_SYSTEM_USER_ID or earliest Nest user. */
  private async resolveEtlSystemUserId(): Promise<string | null> {
    const configured = this.config.get<string>("ETL_SYSTEM_USER_ID")?.trim()
    if (configured) return configured
    const earliest = await this.prisma.db.user.findFirst({
      orderBy: { createdAt: "asc" },
      select: { id: true },
    })
    return earliest?.id ?? null
  }

  async create(dto: CreateSurveyDto, user: AuthenticatedUser) {
    const scope = resolveTenantScope(user.tenantRoles)
    if (
      !isGeoInScope(scope, {
        stateId: dto.stateId,
        districtId: dto.districtId,
        ulbId: dto.ulbId,
        wardId: dto.wardId,
      })
    ) {
      throw new ForbiddenException("Cannot create survey outside your tenant scope")
    }
    if (
      !userHasPermissionInTenant(user, "survey:create", {
        stateId: dto.stateId,
        districtId: dto.districtId,
        ulbId: dto.ulbId,
        wardId: dto.wardId,
      })
    ) {
      throw new ForbiddenException("Missing permission survey:create in this tenant scope")
    }
    await this.assertGeoHierarchy(dto)

    try {
      const survey = await this.surveysRepository.createWithAudit(
        { ...dto, createdById: user.id, assignedToId: user.id, assignedAt: new Date() },
        user.id,
        {
          fullName: user.fullName,
          role: user.tenantRoles.find(role => role.isActive)?.roleName ?? null,
          source: "SYSTEM",
        }
      )
      this.logger.log(`Survey created ${survey.id} by ${user.id}`)
      return survey
    } catch (err: unknown) {
      if (isPrismaUniqueConflict(err)) {
        throw new ConflictException(surveyIdentityConflictMessage(dto.propertyId, "unknown"))
      }
      throw err
    }
  }

  async update(id: string, dto: UpdateSurveyDto, user: AuthenticatedUser) {
    const survey = await this.surveysRepository.findById(id, user)

    const isOwner = survey.createdById === user.id || survey.assignedToId === user.id
    const isAdmin = userHasAdminRole(user)
    if (!isOwner && !isAdmin) {
      throw new ForbiddenException("Only the creator, assignee, or an administrator can edit this survey")
    }
    if (!EDITABLE.includes(survey.surveyStatus) && !(isAdmin && survey.surveyStatus !== "APPROVED")) {
      throw new BadRequestException(`Survey in status ${survey.surveyStatus} cannot be edited`)
    }
    if (survey.surveyStatus === "APPROVED") {
      throw new BadRequestException("Survey cannot be modified in current status")
    }

    const nextGeo = {
      stateId: dto.stateId ?? survey.stateId,
      districtId: dto.districtId ?? survey.districtId,
      ulbId: dto.ulbId ?? survey.ulbId,
      wardId: dto.wardId ?? survey.wardId,
    }
    let savedWard: { wardNumber: string | null; kind: string | null } | null = null
    if (dto.stateId || dto.districtId || dto.ulbId || dto.wardId) {
      const scope = resolveTenantScope(user.tenantRoles)
      if (!isGeoInScope(scope, nextGeo)) {
        throw new ForbiddenException("Cannot move survey outside your tenant scope")
      }
      const verified = await this.assertGeoHierarchy(nextGeo)
      if (dto.wardId) savedWard = { wardNumber: verified.wardNumber, kind: verified.kind }
    }

    const ulbCode = (survey.ulbCode?.trim() || survey.ulb?.code?.trim() || "").trim()
    const wardNo = resolvePropertyWardNumber({
      currentWard: savedWard ?? survey.ward,
      originalWard: survey.originalWard,
      storedWardNumber: survey.wardNumber,
    })
    const parcelNo = ((dto.parcelNumber !== undefined ? dto.parcelNumber : survey.parcelNumber) ?? "").trim()
    const unitNo = ((dto.unitSubNo !== undefined ? dto.unitSubNo : survey.unitSubNo) ?? "").trim()
    const propertyUse = ((dto.propertyUse !== undefined ? dto.propertyUse : survey.propertyUse) ?? "").trim()
    const derivedPropertyId = canonicalFieldPropertyId({
      ulbCode,
      wardNo,
      parcelNo,
      unitNo,
      propertyUse,
    })
    // The client must not choose propertyId. Write it only when the server can derive it.
    const { propertyId: _clientPropertyId, operationId, source, ...dtoWithoutPropertyId } = dto
    void _clientPropertyId
    const geographicWardNumber =
      savedWard && dto.wardId && !isZeroWardKind(savedWard.kind) ? (savedWard.wardNumber ?? "").trim() : ""
    const writeDto = {
      ...dtoWithoutPropertyId,
      ...(derivedPropertyId ? { propertyId: derivedPropertyId } : {}),
      ...(geographicWardNumber ? { wardNumber: geographicWardNumber } : {}),
    }

    const nextPropertyId = derivedPropertyId ?? survey.propertyId
    const nextAssessmentYear = dto.assessmentYear ?? survey.assessmentYear
    const identityChanged =
      nextGeo.ulbId !== survey.ulbId ||
      nextPropertyId !== survey.propertyId ||
      nextAssessmentYear !== survey.assessmentYear
    if (identityChanged) {
      await assertActiveSurveyIdentityAvailable(this.prisma.db, {
        ulbId: nextGeo.ulbId,
        propertyId: nextPropertyId,
        assessmentYear: nextAssessmentYear,
        excludeId: survey.id,
      })
    }

    const nextStatus = survey.surveyStatus === "DRAFT" ? ("IN_PROGRESS" as const) : undefined

    try {
      const updated = await this.surveysRepository.updateWithConcurrency({
        id,
        data: writeDto,
        expectedVersion: survey.serverVersion,
        changedBy: user.id,
        fromStatus: survey.surveyStatus,
        nextStatus,
        previous: survey,
        operationId: operationId ?? null,
        source: source ?? "WEB",
        user,
      })
      if (!updated) {
        throw new ConflictException("Survey was updated by another request. Refresh and try again.")
      }
      if (isAdmin && !isOwner) {
        this.logger.log(`Admin survey correction ${id} by ${user.id}`)
      }
      return updated
    } catch (err: unknown) {
      if (err instanceof ConflictException) throw err
      if (isPrismaUniqueConflict(err)) {
        throw new ConflictException(surveyIdentityConflictMessage(nextPropertyId, "unknown"))
      }
      throw err
    }
  }

  async softDelete(id: string, user: AuthenticatedUser) {
    const survey = await this.surveysRepository.findById(id, user)
    if (survey.surveyStatus === "APPROVED") {
      throw new BadRequestException("Approved surveys cannot be soft-deleted")
    }
    if (survey.surveyStatus === "SUBMITTED") {
      throw new BadRequestException(
        "Submitted surveys cannot be deleted from the Survey Module. Use the QC Module (Admin) instead."
      )
    }
    this.logger.log(`Survey soft-delete ${id} by ${user.id}`)
    return this.surveysRepository.softDelete(id, user.id)
  }

  async restore(id: string, user: AuthenticatedUser) {
    this.logger.log(`Survey restore ${id} by ${user.id}`)
    return this.surveysRepository.restore(id, user)
  }

  async submit(id: string, user: AuthenticatedUser) {
    const survey = await this.surveysRepository.findById(id, user)

    const isAdmin = user.tenantRoles.some(r => r.isActive && r.roleName === "ADMIN")
    if (!isAdmin && survey.createdById !== user.id && survey.assignedToId !== user.id) {
      throw new ForbiddenException("Only the creator or assignee can submit this survey")
    }
    if (!EDITABLE.includes(survey.surveyStatus)) {
      throw new BadRequestException(`Cannot submit survey in status ${survey.surveyStatus}`)
    }

    const issues = collectSurveySubmitIssues({
      propertyId: survey.propertyId,
      constructedYear: survey.constructedYear,
      respondentName: survey.respondentName,
      relationshipWithOwner: survey.relationshipWithOwner,
      mobileNumber: survey.mobileNumber,
      houseDoorNo: survey.houseDoorNo,
      locality: survey.locality,
      colony: survey.colony,
      ownershipType: survey.ownershipType,
      propertyUse: survey.propertyUse,
      propertyType: survey.propertyType,
      situation: survey.situation,
      roadType: survey.roadType,
      taxRateZone: survey.taxRateZone,
      assessmentYear: survey.assessmentYear,
      waterConnection: survey.waterConnection,
      sourceOfWater: survey.sourceOfWater,
      sanitationType: survey.sanitationType,
      solidWasteCollection: survey.solidWasteCollection,
      latitude: survey.latitude == null ? null : Number(survey.latitude),
      longitude: survey.longitude == null ? null : Number(survey.longitude),
      floorCount: survey.floors.length,
      hasFrontPhoto: survey.photos.some(p => p.photoType === PhotoType.FRONT),
      owners: survey.coOwners.map(owner => ({
        name: owner.name,
        fatherOrHusbandName: owner.fatherOrHusbandName,
        mobile: owner.mobile,
        alternateMobile: owner.alternateMobile,
      })),
    })
    if (issues.length === 1) {
      throw new BadRequestException({
        message: issues[0]!.message,
        errors: issues,
      })
    }
    if (issues.length > 1) {
      throw new BadRequestException({
        message: `Survey is incomplete: ${issues.map(item => item.message).join("; ")}`,
        errors: issues,
      })
    }

    await this.completeOpenEditSessions(id, user, survey.surveyStatus)

    const { survey: updated } = await this.surveysRepository.transitionStatus({
      id,
      from: survey.surveyStatus,
      to: "SUBMITTED",
      changedBy: user.id,
      action: "SUBMITTED",
      extra: {
        submittedAt: new Date(),
        rejectedAt: null,
        qcRemarks: null,
        qcStatus: "PENDING",
      },
      resolveOpenQcRemarks: survey.surveyStatus === "REOPENED",
      actorDisplayName: user.fullName,
      actorRole: user.tenantRoles.find(role => role.isActive)?.roleName ?? null,
    })
    this.logger.log(`Survey status SUBMITTED ${id}`)
    return updated
  }

  async approve(id: string, user: AuthenticatedUser) {
    const survey = await this.surveysRepository.findById(id, user)
    if (survey.surveyStatus !== "SUBMITTED") {
      throw new BadRequestException("Only SUBMITTED surveys can be approved")
    }
    if (
      !userHasPermissionInTenant(user, PERMISSIONS.SURVEY_APPROVE, {
        stateId: survey.stateId,
        districtId: survey.districtId,
        ulbId: survey.ulbId,
        wardId: survey.wardId,
      })
    ) {
      throw new ForbiddenException("Missing permission survey:approve in this tenant scope")
    }
    const isAdmin = user.tenantRoles.some(r => r.isActive && r.roleName === "ADMIN")
    if (survey.createdById === user.id && !isAdmin) {
      throw new ForbiddenException("Creators cannot approve their own surveys")
    }

    const { survey: updated } = await this.surveysRepository.transitionStatus({
      id,
      from: "SUBMITTED",
      to: "APPROVED",
      changedBy: user.id,
      action: "APPROVED",
      extra: {
        approvedAt: new Date(),
        rejectedAt: null,
        qcRemarks: null,
        qcStatus: "APPROVED",
      },
      auditNew: { surveyStatus: "APPROVED", qcStatus: "APPROVED" },
      actorDisplayName: user.fullName,
      actorRole: user.tenantRoles.find(role => role.isActive)?.roleName ?? null,
    })
    this.logger.log(`Survey status APPROVED ${id}`)
    return updated
  }

  async reject(id: string, dto: RejectSurveyDto, user: AuthenticatedUser) {
    const survey = await this.surveysRepository.findById(id, user)
    if (survey.surveyStatus !== "SUBMITTED") {
      throw new BadRequestException("Only SUBMITTED surveys can be rejected")
    }
    if (!userHasPermissionInTenant(user, PERMISSIONS.SURVEY_REJECT, survey)) {
      throw new ForbiddenException("Missing permission survey:reject in this tenant scope")
    }
    const isAdmin = user.tenantRoles.some(r => r.isActive && r.roleName === "ADMIN")
    if (survey.createdById === user.id && !isAdmin) {
      throw new ForbiddenException("Creators cannot reject their own surveys")
    }

    const { survey: updated } = await this.surveysRepository.transitionStatus({
      id,
      from: "SUBMITTED",
      to: "REJECTED",
      changedBy: user.id,
      action: "REJECTED",
      extra: {
        rejectedAt: new Date(),
        qcRemarks: dto.qcRemarks,
        qcStatus: "REJECTED",
      },
      auditNew: {
        surveyStatus: "REJECTED",
        qcStatus: "REJECTED",
        qcRemarks: dto.qcRemarks,
        ...(dto.corrections?.length ? { corrections: correctionsAuditValue(dto.corrections) } : {}),
      },
      createQcRemarks: buildQcRemarkRows(dto),
      actorDisplayName: user.fullName,
      actorRole: user.tenantRoles.find(role => role.isActive)?.roleName ?? null,
    })
    this.logger.log(`Survey status REJECTED ${id}`)
    return updated
  }

  async bulkApprove(dto: BulkSurveyIdsDto, user: AuthenticatedUser) {
    const succeeded: string[] = []
    const failed: BulkItemResult[] = []

    for (const id of dto.ids) {
      try {
        await this.approve(id, user)
        succeeded.push(id)
      } catch (error: unknown) {
        failed.push({ id, reason: this.errorMessage(error) })
      }
    }

    await this.prisma.db.securityAudit.create({
      data: {
        action: "SURVEY_BULK_APPROVE",
        actorId: user.id,
        targetType: "Survey",
        targetId: succeeded[0] ?? dto.ids[0] ?? "none",
        metadata: {
          requested: dto.ids.length,
          succeeded,
          failed,
        },
      },
    })

    this.logger.log(`Bulk approve by ${user.id}: ${succeeded.length}/${dto.ids.length}`)
    return { succeeded, failed }
  }

  async bulkSubmit(dto: BulkSurveyIdsDto, user: AuthenticatedUser) {
    const succeeded: string[] = []
    const failed: BulkItemResult[] = []

    for (const id of dto.ids) {
      try {
        await this.submit(id, user)
        succeeded.push(id)
      } catch (error: unknown) {
        failed.push({ id, reason: this.errorMessage(error) })
      }
    }

    await this.prisma.db.securityAudit.create({
      data: {
        action: "SURVEY_BULK_SUBMIT",
        actorId: user.id,
        targetType: "Survey",
        targetId: succeeded[0] ?? dto.ids[0] ?? "none",
        metadata: {
          requested: dto.ids.length,
          succeeded,
          failed,
        },
      },
    })

    this.logger.log(`Bulk submit by ${user.id}: ${succeeded.length}/${dto.ids.length}`)
    return { succeeded, failed }
  }

  async bulkDelete(dto: BulkSurveyIdsDto, user: AuthenticatedUser) {
    const succeeded: string[] = []
    const failed: BulkItemResult[] = []

    for (const id of dto.ids) {
      try {
        await this.softDelete(id, user)
        succeeded.push(id)
      } catch (error: unknown) {
        failed.push({ id, reason: this.errorMessage(error) })
      }
    }

    await this.prisma.db.securityAudit.create({
      data: {
        action: "SURVEY_BULK_DELETE",
        actorId: user.id,
        targetType: "Survey",
        targetId: succeeded[0] ?? dto.ids[0] ?? "none",
        metadata: {
          requested: dto.ids.length,
          succeeded,
          failed,
        },
      },
    })

    this.logger.log(`Bulk delete by ${user.id}: ${succeeded.length}/${dto.ids.length}`)
    return { succeeded, failed }
  }

  async bulkReject(dto: BulkRejectSurveysDto, user: AuthenticatedUser) {
    const succeeded: string[] = []
    const failed: BulkItemResult[] = []

    for (const id of dto.ids) {
      try {
        await this.reject(id, { qcRemarks: dto.qcRemarks }, user)
        succeeded.push(id)
      } catch (error: unknown) {
        failed.push({ id, reason: this.errorMessage(error) })
      }
    }

    await this.prisma.db.securityAudit.create({
      data: {
        action: "SURVEY_BULK_REJECT",
        actorId: user.id,
        targetType: "Survey",
        targetId: succeeded[0] ?? dto.ids[0] ?? "none",
        metadata: {
          requested: dto.ids.length,
          qcRemarks: dto.qcRemarks,
          succeeded,
          failed,
        },
      },
    })

    this.logger.log(`Bulk reject by ${user.id}: ${succeeded.length}/${dto.ids.length}`)
    return { succeeded, failed }
  }

  async bulkExport(dto: BulkExportSurveysDto, user: AuthenticatedUser) {
    const accessible = await this.surveysRepository.findAccessibleByIds(dto.selectedIds, user)
    const accessibleIds = accessible.map(s => s.id)
    if (accessibleIds.length === 0) {
      throw new BadRequestException("No accessible surveys found for export")
    }

    const reportType = dto.reportType ?? "survey_data"
    const filters = { selectedIds: accessibleIds }
    const job = await this.prisma.db.exportJob.create({
      data: {
        createdById: user.id,
        reportType,
        format: ExportFormat.XLSX,
        filters,
      },
      select: { id: true, status: true },
    })

    await this.jobsService.enqueueExport({
      jobId: job.id,
      createdById: user.id,
      format: "xlsx",
      reportType,
      filters,
      tenantRoles: user.tenantRoles,
    })

    await this.prisma.db.securityAudit.create({
      data: {
        action: "SURVEY_BULK_EXPORT",
        actorId: user.id,
        targetType: "ExportJob",
        targetId: job.id,
        metadata: {
          reportType,
          selectedCount: accessibleIds.length,
          skippedCount: dto.selectedIds.length - accessibleIds.length,
        },
      },
    })

    return { jobId: job.id, status: JobStatus.QUEUED, selectedCount: accessibleIds.length }
  }

  private errorMessage(error: unknown): string {
    if (error instanceof Error) return error.message
    return "Unknown error"
  }

  async reopen(id: string, user: AuthenticatedUser) {
    const survey = await this.surveysRepository.findById(id, user)
    if (survey.surveyStatus !== "REJECTED") {
      throw new BadRequestException("Only REJECTED surveys can be reopened")
    }
    if (survey.createdById !== user.id && survey.assignedToId !== user.id && !userHasAdminRole(user)) {
      throw new ForbiddenException("Not allowed to reopen this survey")
    }

    const { survey: updated } = await this.surveysRepository.transitionStatus({
      id,
      from: "REJECTED",
      to: "REOPENED",
      changedBy: user.id,
      action: "REOPENED",
      actorDisplayName: user.fullName,
      actorRole: user.tenantRoles.find(role => role.isActive)?.roleName ?? null,
    })
    this.logger.log(`Survey status REOPENED ${id}`)
    return updated
  }

  async history(id: string, user: AuthenticatedUser) {
    return this.getAuditHistory(id, user)
  }

  async assign(id: string, assigneeId: string, user: AuthenticatedUser) {
    const survey = await this.surveysRepository.findById(id, user)
    if (!EDITABLE.includes(survey.surveyStatus)) {
      throw new BadRequestException(`Cannot assign survey in status ${survey.surveyStatus}`)
    }

    const geo = {
      stateId: survey.stateId,
      districtId: survey.districtId,
      ulbId: survey.ulbId,
      wardId: survey.wardId,
    }

    if (!userHasPermissionInTenant(user, "survey:assign", geo)) {
      throw new ForbiddenException("Missing permission survey:assign in this tenant scope")
    }

    const assignee = await this.prisma.db.user.findUnique({
      where: { id: assigneeId },
      include: {
        tenantRoles: { where: { isActive: true }, include: { role: true } },
      },
    })
    if (!assignee || !assignee.isActive) {
      throw new BadRequestException("Assignee must be an active user")
    }

    const assigneeScope = resolveTenantScope(
      assignee.tenantRoles.map(r => ({
        id: r.id,
        roleId: r.roleId,
        roleName: r.role.name,
        permissions: [],
        stateId: r.stateId,
        districtId: r.districtId,
        ulbId: r.ulbId,
        wardId: r.wardId,
        isActive: r.isActive,
      }))
    )
    if (!isGeoInScope(assigneeScope, geo)) {
      throw new ForbiddenException("Assignee does not belong to the survey tenant scope")
    }

    if (assigneeId === survey.assignedToId) {
      throw new BadRequestException("Survey is already assigned to this user")
    }

    const assigned = await this.surveysRepository.assignSurvey({
      id,
      assigneeId,
      changedBy: user.id,
      previousAssigneeId: survey.assignedToId ?? survey.createdById,
    })
    this.logger.log(`Survey assigned ${id} to ${assigneeId} by ${user.id}`)
    return assigned
  }

  /** Tenant-scoped read for child modules */
  async assertReadableSurvey(surveyId: string, user: AuthenticatedUser) {
    return this.surveysRepository.findById(surveyId, user)
  }

  /**
   * Child-module edits (photos, floors, co-owners).
   * Surveyors edit only their own drafts. Field supervisors monitor and reassign; they do not
   * silently edit another surveyor's draft. QC may correct submitted/returned/reopened records
   * and does not take draft ownership. Administrators may correct in-scope non-approved surveys.
   */
  async assertEditableSurvey(surveyId: string, user: AuthenticatedUser) {
    const survey = await this.surveysRepository.findById(surveyId, user)

    if (survey.surveyStatus === "APPROVED") {
      throw new BadRequestException("Survey cannot be modified in current status")
    }

    if (userHasAdminRole(user)) {
      return survey
    }

    const isOwner = survey.createdById === user.id || survey.assignedToId === user.id
    if (isOwner && EDITABLE.includes(survey.surveyStatus)) {
      return survey
    }

    const qcEditable: SurveyStatus[] = ["SUBMITTED", "REJECTED", "REOPENED"]
    if (user.permissions.includes("survey:approve") && qcEditable.includes(survey.surveyStatus)) {
      return survey
    }

    throw new ForbiddenException("Not allowed to modify this survey")
  }

  async getSurveyOrFail(surveyId: string) {
    const survey = await this.surveysRepository.findByIdRaw(surveyId)
    if (!survey) throw new NotFoundException("Survey not found")
    return survey
  }

  private async assertGeoHierarchy(geo: {
    stateId: string
    districtId: string
    ulbId: string
    wardId: string
  }): Promise<{
    wardNumber: string | null
    kind: string | null
  }> {
    const ward = await this.prisma.db.ward.findUnique({
      where: { id: geo.wardId },
      include: {
        ulb: { include: { district: true } },
      },
    })
    if (!ward) throw new BadRequestException("Invalid wardId")
    if (ward.ulbId !== geo.ulbId) {
      throw new BadRequestException("wardId does not belong to ulbId")
    }
    if (ward.ulb.districtId !== geo.districtId) {
      throw new BadRequestException("ulbId does not belong to districtId")
    }
    if (ward.ulb.district.stateId !== geo.stateId) {
      throw new BadRequestException("districtId does not belong to stateId")
    }
    return { wardNumber: ward.wardNumber, kind: ward.kind }
  }

  /** Public wrapper for QC / customer modules that need hierarchy validation. */
  async assertGeoHierarchyForQc(geo: {
    stateId: string
    districtId: string
    ulbId: string
    wardId: string
  }): Promise<void> {
    await this.assertGeoHierarchy(geo)
  }
}
