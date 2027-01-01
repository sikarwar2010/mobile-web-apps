import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common"
import { Public } from "../common/decorators/public.decorator.js"
import { FileInterceptor } from "@nestjs/platform-express"
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiPropertyOptional,
  ApiTags,
  OmitType,
  PartialType,
} from "@nestjs/swagger"
import { Throttle } from "@nestjs/throttler"
import { PhotoType } from "@workspace/database"
import { Type } from "class-transformer"
import { IsDateString, IsEnum, IsInt, IsOptional, IsString, Min } from "class-validator"
import { memoryStorage } from "multer"
import { PERMISSIONS } from "../common/constants/permissions.js"
import { CurrentUser } from "../common/decorators/current-user.decorator.js"
import { RequirePermission } from "../common/decorators/require-permission.decorator.js"
import { PaginationQueryDto } from "../common/dto/pagination-query.dto.js"
import type { AuthenticatedUser } from "../common/interfaces/authenticated-user.interface.js"
import { CreatePhotoDto, UpdatePhotoDto } from "../floors/dto/related.dto.js"
import { PhotosService } from "./photos.service.js"

class PhotoQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  surveyId?: string
}

class UploadPhotoMetaDto {
  @IsString()
  surveyId!: string

  @IsEnum(PhotoType)
  photoType!: PhotoType

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  width?: number

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  height?: number

  @IsOptional()
  @IsDateString()
  capturedAt?: string
}

class ReplacePhotoMetaDto extends PartialType(OmitType(UploadPhotoMetaDto, ["surveyId"])) {}

/**
 * Per user. A phone back in coverage sends the photos of every survey saved offline, one after another, so the limit
 * has to fit a full day's queue draining at network speed. It still stops a runaway client.
 */
const PHOTO_UPLOAD_LIMIT = { limit: 60, ttl: 60_000 }

@ApiTags("photos")
@ApiBearerAuth()
@Controller("photos")
export class PhotosController {
  constructor(private readonly photosService: PhotosService) {}

  @Get()
  @RequirePermission(PERMISSIONS.SURVEY_VIEW)
  findAll(@Query() query: PhotoQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.photosService.findAll(query, user, query.surveyId)
  }

  @Public()
  @Get("access/:id")
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({ summary: "Stream a survey photo using a short-lived HMAC token (Excel Parcel Images)" })
  async streamByAccessToken(@Param("id") id: string, @Query("token") token: string | undefined) {
    const file = await this.photosService.getFileStreamByAccessToken(id, token)
    return new StreamableFile(file.stream, {
      type: file.contentType,
      length: file.contentLength,
    })
  }

  @Get(":id/download")
  @RequirePermission(PERMISSIONS.SURVEY_VIEW)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: "Get a short-lived signed URL for a private survey photo" })
  download(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.photosService.getDownloadUrl(id, user)
  }

  @Get(":id/file")
  @RequirePermission(PERMISSIONS.SURVEY_VIEW)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({
    summary: "Stream photo bytes through the API (avoids expired Convex URLs and internal MinIO hosts)",
  })
  async streamFile(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    const file = await this.photosService.getFileStream(id, user)
    return new StreamableFile(file.stream, {
      type: file.contentType,
      length: file.contentLength,
    })
  }

  @Get(":id")
  @RequirePermission(PERMISSIONS.SURVEY_VIEW)
  findOne(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.photosService.findById(id, user)
  }

  @Post()
  @RequirePermission(PERMISSIONS.PHOTO_CREATE)
  @ApiOperation({ summary: "Create photo metadata with an existing URL (legacy)" })
  create(@Body() dto: CreatePhotoDto, @CurrentUser() user: AuthenticatedUser) {
    return this.photosService.create(dto, user)
  }

  @Post("upload")
  @RequirePermission(PERMISSIONS.PHOTO_CREATE)
  @Throttle({ default: PHOTO_UPLOAD_LIMIT })
  @ApiOperation({ summary: "Upload image to S3 and store photo metadata" })
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    schema: {
      type: "object",
      required: ["file", "surveyId", "photoType"],
      properties: {
        file: { type: "string", format: "binary" },
        surveyId: { type: "string" },
        photoType: { type: "string", enum: Object.values(PhotoType) },
        width: { type: "number" },
        height: { type: "number" },
        capturedAt: { type: "string", format: "date-time" },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor("file", {
      storage: memoryStorage(),
      limits: { fileSize: 5 * 1024 * 1024 },
    })
  )
  upload(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: UploadPhotoMetaDto,
    @CurrentUser() user: AuthenticatedUser
  ) {
    return this.photosService.upload(body.surveyId, body.photoType, file, user, {
      width: body.width,
      height: body.height,
      capturedAt: body.capturedAt,
    })
  }

  @Put(":id/replace")
  @RequirePermission(PERMISSIONS.PHOTO_UPDATE)
  @Throttle({ default: PHOTO_UPLOAD_LIMIT })
  @ApiOperation({ summary: "Replace photo image in S3" })
  @ApiConsumes("multipart/form-data")
  @UseInterceptors(
    FileInterceptor("file", {
      storage: memoryStorage(),
      limits: { fileSize: 5 * 1024 * 1024 },
    })
  )
  replace(
    @Param("id") id: string,
    @UploadedFile() file: Express.Multer.File,
    @Body() body: ReplacePhotoMetaDto,
    @CurrentUser() user: AuthenticatedUser
  ) {
    return this.photosService.replace(id, file, user, body)
  }

  @Patch(":id")
  @RequirePermission(PERMISSIONS.PHOTO_UPDATE)
  update(@Param("id") id: string, @Body() dto: UpdatePhotoDto, @CurrentUser() user: AuthenticatedUser) {
    return this.photosService.update(id, dto, user)
  }

  @Delete(":id")
  @RequirePermission(PERMISSIONS.PHOTO_DELETE)
  remove(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.photosService.delete(id, user)
  }
}
