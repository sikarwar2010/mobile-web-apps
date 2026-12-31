import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from "@nestjs/common"
import { ApiBearerAuth, ApiProperty, ApiTags } from "@nestjs/swagger"
import { IsString } from "class-validator"
import { PERMISSIONS } from "../common/constants/permissions.js"
import { CurrentUser } from "../common/decorators/current-user.decorator.js"
import { RequirePermission } from "../common/decorators/require-permission.decorator.js"
import type { AuthenticatedUser } from "../common/interfaces/authenticated-user.interface.js"
import { CreateSurveyRentalDto, UpdateSurveyRentalDto } from "./dto/survey-rental.dto.js"
import { SurveyRentalsService } from "./survey-rentals.service.js"

class SurveyRentalQueryDto {
  @ApiProperty()
  @IsString()
  surveyId!: string
}

@ApiTags("survey-rentals")
@ApiBearerAuth()
@Controller("survey-rentals")
export class SurveyRentalsController {
  constructor(private readonly surveyRentalsService: SurveyRentalsService) {}

  @Get()
  @RequirePermission(PERMISSIONS.SURVEY_VIEW)
  findAll(@Query() query: SurveyRentalQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.surveyRentalsService.findBySurvey(query.surveyId, user)
  }

  @Post()
  @RequirePermission(PERMISSIONS.SURVEY_UPDATE)
  create(@Body() dto: CreateSurveyRentalDto, @CurrentUser() user: AuthenticatedUser) {
    return this.surveyRentalsService.create(dto, user)
  }

  @Patch(":id")
  @RequirePermission(PERMISSIONS.SURVEY_UPDATE)
  update(@Param("id") id: string, @Body() dto: UpdateSurveyRentalDto, @CurrentUser() user: AuthenticatedUser) {
    return this.surveyRentalsService.update(id, dto, user)
  }

  @Delete(":id")
  @RequirePermission(PERMISSIONS.SURVEY_UPDATE)
  remove(
    @Param("id") id: string,
    @Query("operationId") operationId: string | undefined,
    @CurrentUser() user: AuthenticatedUser
  ) {
    return this.surveyRentalsService.delete(id, user, operationId)
  }
}
