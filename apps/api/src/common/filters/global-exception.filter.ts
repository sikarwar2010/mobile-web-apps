import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common"
import type { Request, Response } from "express"
import type { ApiResponse } from "../interfaces/api-response.interface.js"
import { safeLogText } from "../logging/safe-log-text.js"
import { prismaErrorCode, prismaUniqueFields } from "../utils/prisma-error.util.js"

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name)

  private isPrismaUniqueConflict(exception: unknown): boolean {
    if (
      typeof exception === "object" &&
      exception !== null &&
      "code" in exception &&
      (exception as { code: string }).code === "P2002"
    ) {
      return true
    }
    if (exception instanceof Error && /Unique constraint failed/i.test(exception.message)) {
      return true
    }
    return false
  }

  private uniqueConflictMessage(exception: unknown): string {
    if (prismaUniqueFields(exception).includes("email")) {
      return "An account with this email already exists."
    }
    return "A duplicate code or name already exists. Use the existing record, or run Dedupe Wards before Sync Wards."
  }

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp()
    const response = ctx.getResponse<Response>()
    const request = ctx.getRequest<Request>()

    let status = HttpStatus.INTERNAL_SERVER_ERROR
    let message = "Internal server error"
    let errors: unknown[] | null = null

    if (exception instanceof HttpException) {
      status = exception.getStatus()
      const body = exception.getResponse()
      // Log full validation / HTTP response body (e.g. class-validator messages)
      this.logger.warn(
        `requestId=${requestIdOf(request)} method=${request.method} route=${routeOf(request)} status=${status} errorCode=${status} message=${safeLogText(JSON.stringify(body))}`
      )
      if (typeof body === "string") {
        message = body
      } else if (typeof body === "object" && body !== null) {
        const obj = body as Record<string, unknown>
        message = (obj.message as string) ?? exception.message
        if (Array.isArray(obj.message)) {
          message = "Validation failed"
          errors = obj.message
        } else if (obj.errors) {
          errors = Array.isArray(obj.errors) ? obj.errors : [obj.errors]
        }
      }
    } else if (isFileTooLarge(exception)) {
      status = HttpStatus.PAYLOAD_TOO_LARGE
      message = "The uploaded file is too large."
      this.logger.warn(
        `requestId=${requestIdOf(request)} method=${request.method} route=${routeOf(request)} status=413 errorCode=413`
      )
    } else if (isDatabasePoolBusy(exception)) {
      status = HttpStatus.SERVICE_UNAVAILABLE
      message = "The server is busy. Please try again in a few seconds."
      // Apps wait this long before they repeat a read or continue an offline sync.
      response.setHeader("Retry-After", "5")
      this.logger.error(
        `requestId=${requestIdOf(request)} method=${request.method} route=${routeOf(request)} status=503 message=no free database connection`
      )
    } else if (isUpstreamTimeout(exception)) {
      status = HttpStatus.GATEWAY_TIMEOUT
      message = "The request timed out while contacting storage. Please try again."
      this.logger.error(
        `requestId=${requestIdOf(request)} method=${request.method} route=${routeOf(request)} status=504 errorCode=504`
      )
    } else if (this.isPrismaUniqueConflict(exception)) {
      status = HttpStatus.CONFLICT
      message = this.uniqueConflictMessage(exception)
      this.logger.warn(`Prisma unique conflict ${request.method} ${routeOf(request)}`)
    } else if (prismaErrorCode(exception) === "P2025") {
      status = HttpStatus.NOT_FOUND
      message = "The record no longer exists. Refresh and try again."
      this.logger.warn(`Prisma record not found ${request.method} ${routeOf(request)}`)
    } else if (prismaErrorCode(exception) === "P2003") {
      status = HttpStatus.CONFLICT
      message = "This record refers to, or is used by, another record that does not allow the change."
      this.logger.warn(`Prisma foreign key conflict ${request.method} ${routeOf(request)}`)
    } else if (exception instanceof Error) {
      // Do not map every Prisma invocation dump to "duplicate" — only real unique failures above.
      const raw = exception.message
      if (/REFRESH_PENDING/i.test(raw) && (/enum/i.test(raw) || /invalid input value/i.test(raw))) {
        status = HttpStatus.SERVICE_UNAVAILABLE
        message =
          "Database is missing MigrationJobType.REFRESH_PENDING. Redeploy migrate (`prisma migrate deploy`), then retry."
        this.logger.error(`Missing REFRESH_PENDING enum ${request.method} ${routeOf(request)}: ${safeLogText(raw)}`)
      } else if (/prisma\./i.test(raw) || /\bP20\d{2}\b/.test(raw)) {
        status = HttpStatus.INTERNAL_SERVER_ERROR
        if (/column .* does not exist|P2022/i.test(raw)) {
          message =
            "Database schema is behind the API. Run `pnpm db:deploy` (or `prisma migrate deploy`) so migrations such as User.requestedRole are applied, then retry."
        } else {
          message = "A database operation failed. Check API logs for details."
        }
        this.logger.error(`Prisma error ${request.method} ${routeOf(request)}: ${safeLogText(raw)}`, exception.stack)
      } else {
        // Unexpected errors can name hosts, paths, keys or SQL. Clients get the generic text; logs get the rest.
        this.logger.error(
          `requestId=${requestIdOf(request)} method=${request.method} route=${routeOf(request)} status=500 message=${safeLogText(raw)}`,
          exception.stack
        )
      }
    } else {
      this.logger.error("Unknown exception", String(exception))
    }

    const payload: ApiResponse = {
      success: false,
      message,
      data: null,
      errors,
      timestamp: new Date().toISOString(),
      path: routeOf(request),
      statusCode: status,
    }

    response.status(status).json(payload)
  }
}

/** `pg-pool` gave up waiting for a connection. Nothing was sent to the database, so repeating the request is safe. */
function isDatabasePoolBusy(exception: unknown): boolean {
  return exception instanceof Error && exception.message.includes("timeout exceeded when trying to connect")
}

function routeOf(request: Request): string {
  return request.url.split("?")[0] ?? request.url
}

function requestIdOf(request: Request): string {
  const header = request.headers?.["x-request-id"]
  return typeof header === "string" && header.length > 0 ? header : "none"
}

function isFileTooLarge(exception: unknown): boolean {
  return (
    typeof exception === "object" && exception !== null && "code" in exception && exception.code === "LIMIT_FILE_SIZE"
  )
}

function isUpstreamTimeout(exception: unknown): boolean {
  return exception instanceof Error && (exception.name === "TimeoutError" || exception.name === "AbortError")
}
