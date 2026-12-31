import { Controller, Get, Param, Patch, Post, Query } from "@nestjs/common"
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger"
import { PERMISSIONS } from "../common/constants/permissions.js"
import { CurrentUser } from "../common/decorators/current-user.decorator.js"
import { RequirePermission } from "../common/decorators/require-permission.decorator.js"
import type { AuthenticatedUser } from "../common/interfaces/authenticated-user.interface.js"
import { NotificationQueryDto } from "./dto/notification-query.dto.js"
import { NotificationsService } from "./notifications.service.js"

@ApiTags("notifications")
@ApiBearerAuth()
@Controller("notifications")
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @RequirePermission(PERMISSIONS.DASHBOARD_VIEW)
  @ApiOperation({ summary: "List persisted notifications for the authenticated user" })
  findAll(@Query() query: NotificationQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.notificationsService.findAll(user, query)
  }

  @Get("unread-count")
  @RequirePermission(PERMISSIONS.DASHBOARD_VIEW)
  @ApiOperation({ summary: "Count unread notifications for the authenticated user" })
  unreadCount(@CurrentUser() user: AuthenticatedUser) {
    return this.notificationsService.getUnreadCount(user)
  }

  @Patch(":id/read")
  @RequirePermission(PERMISSIONS.DASHBOARD_VIEW)
  @ApiOperation({ summary: "Mark one notification as read" })
  markRead(@Param("id") id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.notificationsService.markRead(user, id)
  }

  @Post("read-all")
  @RequirePermission(PERMISSIONS.DASHBOARD_VIEW)
  @ApiOperation({ summary: "Mark all current notifications as read without deleting them" })
  markAllRead(@CurrentUser() user: AuthenticatedUser) {
    return this.notificationsService.markAllRead(user)
  }
}
