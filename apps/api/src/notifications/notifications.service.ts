import { Injectable } from "@nestjs/common"
import type { AuthenticatedUser } from "../common/interfaces/authenticated-user.interface.js"
import type { NotificationQueryDto } from "./dto/notification-query.dto.js"
import { NotificationsRepository } from "./notifications.repository.js"

@Injectable()
export class NotificationsService {
  constructor(private readonly notificationsRepository: NotificationsRepository) {}

  findAll(user: AuthenticatedUser, query: NotificationQueryDto) {
    return this.notificationsRepository.findForUser(user, query)
  }

  getUnreadCount(user: AuthenticatedUser) {
    return this.notificationsRepository.countUnread(user)
  }

  markRead(user: AuthenticatedUser, id: string) {
    return this.notificationsRepository.markRead(user, id)
  }

  markAllRead(user: AuthenticatedUser) {
    return this.notificationsRepository.markAllRead(user, new Date())
  }
}
