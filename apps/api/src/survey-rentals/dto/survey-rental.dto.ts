import { ApiProperty, ApiPropertyOptional, PartialType } from "@nestjs/swagger"
import { Transform } from "class-transformer"
import { IsDateString, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateIf } from "class-validator"

function emptyToNull({ value }: { value: unknown }): unknown {
  if (value === "") return null
  return value
}

export class CreateSurveyRentalDto {
  @ApiProperty()
  @IsString()
  surveyId!: string

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  tenantName!: string

  @ApiPropertyOptional({ nullable: true, description: "Monthly rent in INR. Null means not disclosed." })
  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @Matches(/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/, {
    message: "monthlyRent must be a non-negative amount with at most two decimal places",
  })
  monthlyRent?: string | null

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  rentedPortion?: string | null

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  floorId?: string | null

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  tenantMobile?: string | null

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsDateString()
  tenancyStartDate?: string | null

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  remarks?: string | null

  @ApiPropertyOptional({ description: "Editing-session id so rental changes merge into SURVEY_UPDATED" })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  operationId?: string
}

export class UpdateSurveyRentalDto extends PartialType(CreateSurveyRentalDto) {}
