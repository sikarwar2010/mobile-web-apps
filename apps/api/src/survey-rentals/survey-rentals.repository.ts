import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common"
import { Prisma } from "@workspace/database"
import { PrismaService } from "../prisma/prisma.service.js"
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
    return this.prisma.db.$transaction(async tx => {
      const created = await tx.surveyRental.create({
        data: {
          surveyId: dto.surveyId,
          tenantName: dto.tenantName.trim(),
          monthlyRent: toDecimal(dto.monthlyRent ?? null) ?? null,
          rentedPortion: dto.rentedPortion?.trim() || null,
          floorId: dto.floorId || null,
          tenantMobile: dto.tenantMobile?.trim() || null,
          tenancyStartDate: dto.tenancyStartDate ? new Date(dto.tenancyStartDate) : null,
          remarks: dto.remarks?.trim() || null,
          createdById: actorId,
          updatedById: actorId,
        },
      })
      await createSurveyAuditRow(tx, {
        surveyId: dto.surveyId,
        action: "RENTAL_CREATED",
        changedBy: actorId,
        newValue: { id: created.id, tenantName: created.tenantName },
      })
      return created
    })
  }

  async update(id: string, dto: UpdateSurveyRentalDto, actorId: string) {
    const existing = await this.findById(id)
    return this.prisma.db.$transaction(async tx => {
      const updated = await tx.surveyRental.update({
        where: { id },
        data: {
          ...(dto.tenantName !== undefined ? { tenantName: dto.tenantName.trim() } : {}),
          ...(dto.monthlyRent !== undefined ? { monthlyRent: toDecimal(dto.monthlyRent) ?? null } : {}),
          ...(dto.rentedPortion !== undefined ? { rentedPortion: dto.rentedPortion?.trim() || null } : {}),
          ...(dto.floorId !== undefined ? { floorId: dto.floorId || null } : {}),
          ...(dto.tenantMobile !== undefined ? { tenantMobile: dto.tenantMobile?.trim() || null } : {}),
          ...(dto.tenancyStartDate !== undefined
            ? { tenancyStartDate: dto.tenancyStartDate ? new Date(dto.tenancyStartDate) : null }
            : {}),
          ...(dto.remarks !== undefined ? { remarks: dto.remarks?.trim() || null } : {}),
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
      return updated
    })
  }

  async delete(id: string, actorId: string) {
    const existing = await this.findById(id)
    return this.prisma.db.$transaction(async tx => {
      await tx.surveyRental.delete({ where: { id } })
      await createSurveyAuditRow(tx, {
        surveyId: existing.surveyId,
        action: "RENTAL_DELETED",
        changedBy: actorId,
        oldValue: { id: existing.id, tenantName: existing.tenantName },
      })
      return existing
    })
  }
}
