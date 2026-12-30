import { Module } from "@nestjs/common"
import { SurveysModule } from "../surveys/surveys.module.js"
import { SurveyRentalsController } from "./survey-rentals.controller.js"
import { SurveyRentalsRepository } from "./survey-rentals.repository.js"
import { SurveyRentalsService } from "./survey-rentals.service.js"

@Module({
  imports: [SurveysModule],
  controllers: [SurveyRentalsController],
  providers: [SurveyRentalsService, SurveyRentalsRepository],
  exports: [SurveyRentalsService],
})
export class SurveyRentalsModule {}
