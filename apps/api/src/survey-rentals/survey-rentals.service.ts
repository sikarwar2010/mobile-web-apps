import { BadRequestException, Injectable } from "@nestjs/common"
import { indianMobileError, occupancyShowsTenants } from "@workspace/validation"
import type { AuthenticatedUser } from "../common/interfaces/authenticated-user.interface.js"
import { userHasPermissionInTenant } from "../common/utils/tenant-scope.util.js"
import { SurveysService } from "../surveys/surveys.service.js"
import type { CreateSurveyRentalDto, UpdateSurveyRentalDto } from "./dto/survey-rental.dto.js"
import { SurveyRentalsRepository } from "./survey-rentals.repository.js"

@Injectable()
export class SurveyRentalsService {
  constructor(
    private readonly repository: SurveyRentalsRepository,
    private readonly surveysService: SurveysService
  ) {}

  async findBySurvey(surveyId: string, user: AuthenticatedUser) {
    const survey = await this.surveysService.assertReadableSurvey(surveyId, user)
    const rows = await this.repository.findBySurvey(surveyId)
    const canSeeTenantContact =
      userHasPermissionInTenant(user, "survey:update", survey) ||
      userHasPermissionInTenant(user, "survey:approve", survey)
    if (canSeeTenantContact) return rows
    return rows.map(row => ({ ...row, tenantMobile: null }))
  }

  async create(dto: CreateSurveyRentalDto, user: AuthenticatedUser) {
    const survey = await this.surveysService.assertEditableSurvey(dto.surveyId, user)
    if (!occupancyShowsTenants(survey.occupancyStatus)) {
      throw new BadRequestException("Tenant records can be added only when the property is fully or partially rented")
    }
    if (!dto.tenantName.trim()) {
      throw new BadRequestException("Tenant name is required")
    }
    if (dto.tenantMobile?.trim()) {
      const mobileError = indianMobileError(dto.tenantMobile)
      if (mobileError) throw new BadRequestException(mobileError)
    }
    if (dto.floorId) {
      await this.repository.assertFloorBelongsToSurvey(dto.floorId, dto.surveyId)
    }
    return this.repository.create(dto, user.id)
  }

  async update(id: string, dto: UpdateSurveyRentalDto, user: AuthenticatedUser) {
    const existing = await this.repository.findById(id)
    const survey = await this.surveysService.assertEditableSurvey(existing.surveyId, user)
    if (!occupancyShowsTenants(survey.occupancyStatus)) {
      throw new BadRequestException("Tenant records can be edited only when the property is fully or partially rented")
    }
    if (dto.floorId) {
      await this.repository.assertFloorBelongsToSurvey(dto.floorId, existing.surveyId)
    }
    if (dto.tenantMobile?.trim()) {
      const mobileError = indianMobileError(dto.tenantMobile)
      if (mobileError) throw new BadRequestException(mobileError)
    }
    return this.repository.update(id, dto, user.id)
  }

  async delete(id: string, user: AuthenticatedUser, operationId?: string) {
    const existing = await this.repository.findById(id)
    await this.surveysService.assertEditableSurvey(existing.surveyId, user)
    return this.repository.delete(id, user.id, operationId)
  }
}
