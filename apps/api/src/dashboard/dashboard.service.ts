import { Injectable } from "@nestjs/common"
import { SharedCacheService } from "../cache/shared-cache.service.js"
import type { AuthenticatedUser } from "../common/interfaces/authenticated-user.interface.js"
import { resolveTenantScope, tenantScopeKey } from "../common/utils/tenant-scope.util.js"
import { DashboardRepository } from "./dashboard.repository.js"

export type QueueHealth = "Backlogged" | "Elevated" | "Healthy"

@Injectable()
export class DashboardService {
  constructor(
    private readonly dashboardRepository: DashboardRepository,
    private readonly cache: SharedCacheService
  ) {}

  async getSummary(user: AuthenticatedUser) {
    const legacy = await this.dashboardRepository.getSummary(user)

    // Bucket-based KPIs: Pending QC = SUBMITTED + PENDING only (excludes drafts).
    const draft = legacy.buckets.fieldDraft
    const pendingQc = legacy.buckets.pendingQc
    const approvedQc = legacy.buckets.approved
    const rejections = legacy.buckets.returned
    const reviewed = approvedQc + rejections
    const rejectionRate = reviewed > 0 ? Math.round((rejections / reviewed) * 1000) / 10 : 0
    const queueHealth = this.resolveQueueHealth(pendingQc, approvedQc)

    return {
      totalSurveys: legacy.total,
      draft,
      pendingQc,
      createdToday: legacy.today.created,
      createdTodaySubmitted: legacy.today.submitted,
      approvedQc,
      rejections,
      rejectionRate,
      queueHealth,
      ...legacy,
    }
  }

  // Trends and head counts may be up to 20 seconds old. Both depend only on the caller's scope, which is the key.
  // The summary above is never cached: its totals must move as soon as a survey is approved.
  getOrganization(user: AuthenticatedUser) {
    const key = `organization:${tenantScopeKey(resolveTenantScope(user.tenantRoles))}`
    return this.cache.getOrLoad("dashboard", key, () => this.dashboardRepository.getOrganization(user))
  }

  getAnalytics(user: AuthenticatedUser) {
    const key = `analytics:${tenantScopeKey(resolveTenantScope(user.tenantRoles))}`
    return this.cache.getOrLoad("dashboard", key, () => this.dashboardRepository.getAnalytics(user))
  }

  private resolveQueueHealth(pendingQc: number, approvedQc: number): QueueHealth {
    if (pendingQc === 0) return "Healthy"
    if (pendingQc > approvedQc) return "Backlogged"
    if (pendingQc > 100) return "Elevated"
    return "Healthy"
  }
}
