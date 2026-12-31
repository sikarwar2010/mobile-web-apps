import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common"
import { Prisma } from "@workspace/database"
import { PrismaService } from "../prisma/prisma.service.js"
import { recordRentalSessionChange } from "../surveys/survey-edit-session.js"
import { createSurveyAuditRow } from "../surveys/survey-audit-write.js"
import type { CreateSurveyRentalDto, UpdateSurveyRentalDto } from "./dto/survey-rental.dto.js"

function toDecimal(value: string | null | undefined): Prisma.Decimal | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  return new Prisma.Decimal(value)
}

@Injectable()
export class SurveyRentalsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findBySurvey(surveyId: string) {
    return this.prisma.db.surveyRental.findMany({
      where: { surveyId },
      orderBy: { createdAt: "asc" },
    })
  }

  async findById(id: string) {
    const item = await this.prisma.db.surveyRental.findUnique({ where: { id } })
    if (!item) throw new NotFoundException("Rental record not found")
    return item
  }

  async assertFloorBelongsToSurvey(floorId: string, surveyId: string) {
    const floor = await this.prisma.db.floor.findFirst({
      where: { id: floorId, surveyId },
      select: { id: true },
    })
    if (!floor) {
      throw new BadRequestException("Referenced floor does not belong to this survey")
    }
  }

  async create(dto: CreateSurveyRentalDto, actorId: string) {
    const { operationId, ...fields } = dto
    return this.prisma.db.$transaction(async tx => {
      const created = await tx.surveyRental.create({
        data: {
          surveyId: fields.surveyId,
          tenantName: fields.tenantName.trim(),
          monthlyRent: toDecimal(fields.monthlyRent ?? null) ?? null,
          rentedPortion: fields.rentedPortion?.trim() || null,
          floorId: fields.floorId || null,
          tenantMobile: fields.tenantMobile?.trim() || null,
          tenancyStartDate: fields.tenancyStartDate ? new Date(fields.tenancyStartDate) : null,
          remarks: fields.remarks?.trim() || null,
          createdById: actorId,
          updatedById: actorId,
        },
      })
      await createSurveyAuditRow(tx, {
        surveyId: fields.surveyId,
        action: "RENTAL_CREATED",
        changedBy: actorId,
        newValue: { id: created.id, tenantName: created.tenantName },
      })
      await recordRentalSessionChange(tx, {
        surveyId: fields.surveyId,
        actorId,
        operationId: operationId ?? null,
        source: "SYSTEM",
        summary: { field: `rental:${created.id}`, from: null, to: created.tenantName },
      })
      return created
    })
  }

  async update(id: string, dto: UpdateSurveyRentalDto, actorId: string) {
    const existing = await this.findById(id)
    const { operationId, ...fields } = dto
    return this.prisma.db.$transaction(async tx => {
      const updated = await tx.surveyRental.update({
        where: { id },
        data: {
          ...(fields.tenantName !== undefined ? { tenantName: fields.tenantName.trim() } : {}),
          ...(fields.monthlyRent !== undefined ? { monthlyRent: toDecimal(fields.monthlyRent) ?? null } : {}),
          ...(fields.rentedPortion !== undefined ? { rentedPortion: fields.rentedPortion?.trim() || null } : {}),
          ...(fields.floorId !== undefined ? { floorId: fields.floorId || null } : {}),
          ...(fields.tenantMobile !== undefined ? { tenantMobile: fields.tenantMobile?.trim() || null } : {}),
          ...(fields.tenancyStartDate !== undefined
            ? { tenancyStartDate: fields.tenancyStartDate ? new Date(fields.tenancyStartDate) : null }
            : {}),
          ...(fields.remarks !== undefined ? { remarks: fields.remarks?.trim() || null } : {}),
          updatedById: actorId,
        },
      })
      await createSurveyAuditRow(tx, {
        surveyId: existing.surveyId,
        action: "RENTAL_UPDATED",
        changedBy: actorId,
        oldValue: { id: existing.id, tenantName: existing.tenantName },
        newValue: { id: updated.id, tenantName: updated.tenantName },
      })
      await recordRentalSessionChange(tx, {
        surveyId: existing.surveyId,
        actorId,
        operationId: operationId ?? null,
        source: "SYSTEM",
        summary: { field: `rental:${updated.id}`, from: existing.tenantName, to: updated.tenantName },
      })
      return updated
    })
  }

  async delete(id: string, actorId: string, operationId?: string | null) {
    const existing = await this.findById(id)
    return this.prisma.db.$transaction(async tx => {
      await tx.surveyRental.delete({ where: { id } })
      await createSurveyAuditRow(tx, {
        surveyId: existing.surveyId,
        action: "RENTAL_DELETED",
        changedBy: actorId,
        oldValue: { id: existing.id, tenantName: existing.tenantName },
      })
      await recordRentalSessionChange(tx, {
        surveyId: existing.surveyId,
        actorId,
        operationId: operationId ?? null,
        source: "SYSTEM",
        summary: { field: `rental:${existing.id}`, from: existing.tenantName, to: null },
      })
      return existing
    })
  }
}
