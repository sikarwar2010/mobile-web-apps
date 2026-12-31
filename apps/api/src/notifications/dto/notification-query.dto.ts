import { ApiPropertyOptional } from "@nestjs/swagger"
import { IsIn, IsOptional } from "class-validator"
import { PaginationQueryDto } from "../../common/dto/pagination-query.dto.js"

export class NotificationQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ["all", "unread", "read"], default: "all" })
  @IsOptional()
  @IsIn(["all", "unread", "read"])
  read?: "all" | "unread" | "read" = "all"
}
