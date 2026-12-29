import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common"
import { ConfigService } from "@nestjs/config"
import { PhotoType } from "@workspace/database"
import { resolvePhotoAccessSecret, verifyPhotoAccessToken } from "@workspace/excel-reports"
import type { PaginationQueryDto } from "../common/dto/pagination-query.dto.js"
import type { AuthenticatedUser } from "../common/interfaces/authenticated-user.interface.js"
import { ConfigAuditService } from "../config-audit/config-audit.service.js"
import type { CreatePhotoDto, UpdatePhotoDto } from "../floors/dto/related.dto.js"
import { StorageService } from "../storage/storage.service.js"
import { isMissingObjectError, resolveStoredObjectKey, siblingObjectKeys } from "../surveys/survey-photo-urls.js"
import { SurveysService } from "../surveys/surveys.service.js"
import { PhotosRepository } from "./photos.repository.js"

@Injectable()
export class PhotosService {
  private readonly logger = new Logger(PhotosService.name)

  constructor(
    private readonly photosRepository: PhotosRepository,
    private readonly surveysService: SurveysService,
    private readonly storageService: StorageService,
    private readonly configService: ConfigService,
    private readonly configAudit: ConfigAuditService
  ) {}

  async findAll(query: PaginationQueryDto, user: AuthenticatedUser, surveyId?: string) {
    if (!surveyId) {
      throw new BadRequestException("surveyId query parameter is required")
    }
    await this.surveysService.assertReadableSurvey(surveyId, user)
    return this.photosRepository.findAll(query, surveyId)
  }

  async findById(id: string, user: AuthenticatedUser) {
    const photo = await this.photosRepository.findById(id)
    await this.surveysService.assertReadableSurvey(photo.surveyId, user)
    return photo
  }

  async getDownloadUrl(id: string, user: AuthenticatedUser, expiresInSeconds = 900) {
    const photo = await this.photosRepository.findById(id)
    await this.surveysService.assertReadableSurvey(photo.surveyId, user)
    const objectKey = resolveStoredObjectKey(photo)
    if (objectKey) {
      const url = await this.storageService.getPresignedDownloadUrl(objectKey, expiresInSeconds)
      return { photoId: photo.id, url, expiresInSeconds }
    }

    const fallback = [photo.sourceUrl, photo.url].find(value => /^https?:\/\//i.test((value ?? "").trim()))
    if (fallback) {
      return { photoId: photo.id, url: fallback.trim(), expiresInSeconds: 0 }
    }

    throw new BadRequestException("Photo is not stored in private object storage")
  }

  async getFileStream(id: string, user: AuthenticatedUser) {
    const photo = await this.photosRepository.findById(id)
    await this.surveysService.assertReadableSurvey(photo.surveyId, user)
    return this.streamPhoto(photo)
  }

  async getFileStreamByAccessToken(id: string, token: string | undefined) {
    const secret = resolvePhotoAccessSecret({
      PHOTO_ACCESS_TOKEN_SECRET: this.configService.get<string>("PHOTO_ACCESS_TOKEN_SECRET"),
      DEMAND_NOTICE_PRINT_SECRET: this.configService.get<string>("DEMAND_NOTICE_PRINT_SECRET"),
      CLERK_SECRET_KEY: this.configService.get<string>("CLERK_SECRET_KEY"),
    })
    if (!secret || !token?.trim()) {
      throw new UnauthorizedException("Photo access token is required")
    }
    let claims
    try {
      claims = verifyPhotoAccessToken(token.trim(), secret)
    } catch {
      throw new UnauthorizedException("Invalid or expired photo access token")
    }
    if (claims.photoId !== id) {
      throw new UnauthorizedException("Invalid or expired photo access token")
    }

    const photo = await this.photosRepository.findById(id)
    const survey = await this.surveysService.getSurveyOrFail(photo.surveyId)
    if (survey.deletedAt) {
      throw new NotFoundException("Photo not found")
    }

    const file = await this.streamPhoto(photo)
    await this.configAudit.log({
      entityType: "Photo",
      entityId: photo.id,
      action: "DOWNLOAD",
      newValue: { surveyId: photo.surveyId, jobId: claims.jobId ?? null, via: "hmac" },
    })
    return file
  }

  private async streamPhoto(photo: {
    id: string
    surveyId: string
    objectKey: string | null
    url: string
    sourceUrl: string | null
    mimeType: string | null
  }) {
    const objectKey = resolveStoredObjectKey(photo)
    if (!objectKey) {
      throw new NotFoundException("Photo file is not stored in object storage")
    }

    const keys = siblingObjectKeys(objectKey)
    let lastError: unknown
    for (const key of keys) {
      try {
        const file = await this.storageService.getObjectStream(key)
        if (key !== photo.objectKey) {
          void this.persistResolvedObjectKey(photo.id, key)
        }
        return {
          stream: file.body,
          contentType: file.contentType ?? photo.mimeType ?? "application/octet-stream",
          contentLength: file.contentLength,
        }
      } catch (err) {
        if (!isMissingObjectError(err)) {
          throw err
        }
        lastError = err
      }
    }

    this.logger.warn(
      `Photo object missing photo=${photo.id} survey=${photo.surveyId} tried=${keys.join(",")}: ${String(lastError)}`
    )
    throw new NotFoundException("Photo file is not stored in object storage")
  }

  private persistResolvedObjectKey(photoId: string, objectKey: string): void {
    void this.photosRepository.update(photoId, { objectKey }).catch((err: unknown) => {
      this.logger.warn(`Failed to persist resolved objectKey photo=${photoId}: ${String(err)}`)
    })
  }

  /**
   * Metadata routes take the object key from the client. A photo row makes its object readable and deletable
   * through the API, so the key must be one of this survey's own uploads (see StorageService.buildKey).
   */
  private assertOwnObjectKey(objectKey: string | undefined, surveyId: string): void {
    if (objectKey === undefined) return
    const segments = objectKey.split("/")
    const own =
      segments.length === 8 &&
      segments[0] === "uploads" &&
      segments[5] === "survey" &&
      segments[6] === surveyId &&
      segments.every(segment => segment !== "" && segment !== "." && segment !== "..")
    if (!own) throw new BadRequestException("objectKey does not belong to this survey")
  }

  async create(dto: CreatePhotoDto, user: AuthenticatedUser) {
    await this.surveysService.assertEditableSurvey(dto.surveyId, user)
    this.assertOwnObjectKey(dto.objectKey, dto.surveyId)
    return this.photosRepository.create(dto)
  }

  async upload(
    surveyId: string,
    photoType: PhotoType,
    file: Express.Multer.File,
    user: AuthenticatedUser,
    meta?: { width?: number; height?: number; capturedAt?: string }
  ) {
    if (!file) throw new BadRequestException("Image file is required")
    const survey = await this.surveysService.assertEditableSurvey(surveyId, user)

    const uploaded = await this.storageService.uploadImage({
      buffer: file.buffer,
      mimeType: file.mimetype,
      originalName: file.originalname,
      stateId: survey.stateId,
      districtId: survey.districtId,
      ulbId: survey.ulbId,
      wardId: survey.wardId,
      surveyId,
    })

    try {
      const photo = await this.photosRepository.create({
        surveyId,
        photoType,
        url: uploaded.url,
        width: meta?.width,
        height: meta?.height,
        sizeKB: uploaded.sizeKB,
        storageProvider: uploaded.provider,
        bucket: uploaded.bucket,
        objectKey: uploaded.key,
        mimeType: uploaded.mimeType,
        sizeBytes: uploaded.sizeBytes,
        checksum: uploaded.checksum,
        etag: uploaded.etag,
        capturedAt: meta?.capturedAt,
      })
      this.logger.log(
        `operation=upload surveyId=${surveyId} photoId=${photo.id} photoType=${photoType} userId=${user.id}`
      )
      return photo
    } catch (err) {
      const removed = await this.storageService.deleteObject(uploaded.key)
      if (!removed.deleted) {
        this.logger.error(
          `operation=upload surveyId=${surveyId} photoType=${photoType} userId=${user.id} storageRollback=failed`
        )
      }
      throw err
    }
  }

  async update(id: string, dto: UpdatePhotoDto, user: AuthenticatedUser) {
    const photo = await this.photosRepository.findById(id)
    await this.surveysService.assertEditableSurvey(photo.surveyId, user)
    this.assertOwnObjectKey(dto.objectKey, photo.surveyId)
    return this.photosRepository.update(id, dto)
  }

  async replace(
    id: string,
    file: Express.Multer.File,
    user: AuthenticatedUser,
    meta?: { photoType?: PhotoType; width?: number; height?: number; capturedAt?: string }
  ) {
    if (!file) throw new BadRequestException("Image file is required")
    const existing = await this.photosRepository.findById(id)
    const survey = await this.surveysService.assertEditableSurvey(existing.surveyId, user)

    const uploaded = await this.storageService.uploadImage({
      buffer: file.buffer,
      mimeType: file.mimetype,
      originalName: file.originalname,
      stateId: survey.stateId,
      districtId: survey.districtId,
      ulbId: survey.ulbId,
      wardId: survey.wardId,
      surveyId: existing.surveyId,
    })

    try {
      const photo = await this.photosRepository.update(id, {
        photoType: meta?.photoType,
        url: uploaded.url,
        width: meta?.width,
        height: meta?.height,
        sizeKB: uploaded.sizeKB,
        storageProvider: uploaded.provider,
        bucket: uploaded.bucket,
        objectKey: uploaded.key,
        mimeType: uploaded.mimeType,
        sizeBytes: uploaded.sizeBytes,
        checksum: uploaded.checksum,
        etag: uploaded.etag,
        capturedAt: meta?.capturedAt,
      })
      const previousKey = existing.objectKey
      if (previousKey && previousKey !== uploaded.key) {
        const removed = await this.storageService.deleteObject(previousKey)
        if (!removed.deleted) {
          this.logger.error(
            `operation=replace photoId=${id} surveyId=${existing.surveyId} photoType=${existing.photoType} userId=${user.id} storageCleanup=failed`
          )
        }
      }
      this.logger.log(
        `operation=replace photoId=${id} surveyId=${existing.surveyId} photoType=${photo.photoType} userId=${user.id}`
      )
      return photo
    } catch (err) {
      const removed = await this.storageService.deleteObject(uploaded.key)
      if (!removed.deleted) {
        this.logger.error(
          `operation=replace photoId=${id} surveyId=${existing.surveyId} photoType=${existing.photoType} userId=${user.id} storageRollback=failed`
        )
      }
      throw err
    }
  }

  async delete(id: string, user: AuthenticatedUser) {
    const photo = await this.photosRepository.findById(id)
    await this.surveysService.assertEditableSurvey(photo.surveyId, user)
    const storageKey = photo.objectKey ?? photo.url
    const removed = await this.storageService.deleteObject(storageKey)
    if (storageKey && !removed.deleted) {
      this.logger.error(
        `operation=delete photoId=${id} surveyId=${photo.surveyId} photoType=${photo.photoType} userId=${user.id} storageDelete=failed`
      )
      throw new ServiceUnavailableException("The photo could not be removed from storage. Try again.")
    }
    return this.photosRepository.delete(id)
  }
}
