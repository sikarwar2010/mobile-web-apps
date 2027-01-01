import { Injectable } from "@nestjs/common"
import { Prisma } from "@workspace/database"
import type { AuthenticatedUser } from "../common/interfaces/authenticated-user.interface.js"
import { tallySurveyBuckets } from "../common/utils/survey-bucket.util.js"
import { buildTenantSql, buildTenantWhere, resolveTenantScope } from "../common/utils/tenant-scope.util.js"
import { PrismaService } from "../prisma/prisma.service.js"

function compactIds(ids: ReadonlyArray<string | null | undefined>): string[] {
  return [...new Set(ids.filter((id): id is string => Boolean(id)))]
}

/** Surveys per month ("2027-01") or per day ("2027-01-31"), counted by the database in UTC. */
type PeriodCount = { period: string; count: number }

function countBy<Row extends { _count: { _all: number } }>(
  rows: readonly Row[],
  key: (row: Row) => string | null
): Map<string, number> {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const value = key(row)
    if (value) counts.set(value, (counts.get(value) ?? 0) + row._count._all)
  }
  return counts
}

function topCounts(counts: ReadonlyMap<string, number>, take = 8): Array<{ id: string; count: number }> {
  return [...counts]
    .map(([id, count]) => ({ id, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, take)
}

@Injectable()
export class DashboardRepository {
  constructor(private readonly prisma: PrismaService) {}

  async getSummary(user: AuthenticatedUser) {
    const scope = resolveTenantScope(user.tenantRoles)
    const tenantWhere = buildTenantWhere(scope)
    const where: Prisma.SurveyWhereInput = {
      deletedAt: null,
      ...(tenantWhere ?? {}),
    }

    const now = new Date()
    const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
    const monthsBack = 11
    const trendStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsBack, 1))

    const tenantSql = buildTenantSql(scope)

    const [
      statusCells,
      recent,
      todayCreated,
      todaySubmitted,
      todayApproved,
      trendRows,
      topSurveyorRows,
      importJobs,
      exportJobs,
    ] = await Promise.all([
      // One pass over the scope. Every total, status, district, ULB and ward figure below is added up from these rows,
      // so the cards also always agree with each other.
      this.prisma.db.survey.groupBy({
        by: ["districtId", "ulbId", "wardId", "surveyStatus", "qcStatus"],
        where,
        _count: { _all: true, gpsAccuracyMeters: true },
        _sum: { gpsAccuracyMeters: true },
      }),
      this.prisma.db.survey.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          propertyId: true,
          surveyStatus: true,
          createdAt: true,
          submittedAt: true,
        },
      }),
      this.prisma.db.survey.count({
        where: { ...where, createdAt: { gte: startOfToday } },
      }),
      this.prisma.db.survey.count({
        where: { ...where, submittedAt: { gte: startOfToday } },
      }),
      this.prisma.db.survey.count({
        where: { ...where, approvedAt: { gte: startOfToday } },
      }),
      this.prisma.db.$queryRaw<PeriodCount[]>`
        SELECT to_char("createdAt", 'YYYY-MM') AS "period", COUNT(*)::int AS "count"
        FROM "surveys"
        WHERE "deletedAt" IS NULL AND ${tenantSql} AND "createdAt" >= ${trendStart}
        GROUP BY 1
      `,
      this.prisma.db.survey.groupBy({
        by: ["createdById"],
        where,
        _count: { _all: true },
        orderBy: { _count: { createdById: "desc" } },
        take: 5,
      }),
      this.prisma.db.importJob.findMany({
        where: { createdById: user.id },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { id: true, status: true, originalName: true, processedRows: true, totalRows: true, createdAt: true },
      }),
      this.prisma.db.exportJob.findMany({
        where: { createdById: user.id },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { id: true, status: true, reportType: true, format: true, rowCount: true, createdAt: true },
      }),
    ])

    const buckets = tallySurveyBuckets(statusCells)
    const total = buckets.total
    const statusMap = Object.fromEntries(countBy(statusCells, row => row.surveyStatus))
    const qcStatusMap = Object.fromEntries(countBy(statusCells, row => row.qcStatus))
    const districtRows = topCounts(countBy(statusCells, row => row.districtId))
    const ulbRows = topCounts(countBy(statusCells, row => row.ulbId))
    const gpsReadings = statusCells.reduce((sum, row) => sum + row._count.gpsAccuracyMeters, 0)
    const gpsTotal = statusCells.reduce((sum, row) => sum + (row._sum.gpsAccuracyMeters?.toNumber() ?? 0), 0)
    const wards = this.toWardCounts(statusCells).slice(0, 8)
    const districtIds = districtRows.map(row => row.id)
    const summaryUlbIds = ulbRows.map(row => row.id)
    const wardIds = compactIds(wards.map(ward => ward.id))
    const [districts, ulbs, wardDetails] = await Promise.all([
      districtIds.length
        ? this.prisma.db.district.findMany({
            where: { id: { in: districtIds } },
            select: { id: true, name: true },
          })
        : Promise.resolve([]),
      summaryUlbIds.length
        ? this.prisma.db.ulb.findMany({
            where: { id: { in: summaryUlbIds } },
            select: { id: true, name: true },
          })
        : Promise.resolve([]),
      wardIds.length
        ? this.prisma.db.ward.findMany({
            where: { id: { in: wardIds } },
            select: { id: true, wardName: true, wardNumber: true },
          })
        : Promise.resolve([]),
    ])
    const districtNames = new Map(districts.map(district => [district.id, district.name]))
    const ulbNames = new Map(ulbs.map(ulb => [ulb.id, ulb.name]))
    const wardNames = new Map(wardDetails.map(ward => [ward.id, ward.wardName || `Ward ${ward.wardNumber}`]))
    const byDistrict = districtRows.map(row => ({
      ...row,
      name: districtNames.get(row.id) ?? "Unknown district",
    }))
    const byUlb = ulbRows.map(row => ({ ...row, name: ulbNames.get(row.id) ?? "Unknown ULB" }))
    const byWard = wards.map(ward => ({
      ...ward,
      name: wardNames.get(ward.id) ?? "Unknown ward",
    }))

    const monthlyTrend = this.buildMonthlyTrend(trendRows, monthsBack + 1)

    const surveyorIds = compactIds(topSurveyorRows.map(row => row.createdById))
    const surveyors = surveyorIds.length
      ? await this.prisma.db.user.findMany({
          where: { id: { in: surveyorIds } },
          select: { id: true, fullName: true, email: true },
        })
      : []
    const surveyorMap = new Map(surveyors.map(u => [u.id, u]))
    const topSurveyors = topSurveyorRows.map(r => ({
      id: r.createdById,
      fullName: surveyorMap.get(r.createdById)?.fullName ?? "Unknown",
      email: surveyorMap.get(r.createdById)?.email ?? "",
      count: r._count._all,
    }))

    return {
      total,
      byStatus: statusMap,
      qcStatus: qcStatusMap,
      buckets,
      recent,
      today: {
        created: todayCreated,
        submitted: todaySubmitted,
        approved: todayApproved,
      },
      pendingApproval: buckets.pendingQc,
      rejected: buckets.returned,
      byDistrict,
      byUlb,
      byWard,
      monthlyTrend,
      topSurveyors,
      gps: {
        averageAccuracyMeters: gpsReadings > 0 ? gpsTotal / gpsReadings : null,
      },
      jobs: {
        imports: importJobs,
        exports: exportJobs,
      },
    }
  }

  private toWardCounts(
    rows: Array<{ wardId: string | null; surveyStatus: string; _count: { _all: number } }>
  ): Array<{ id: string; count: number; byStatus: Record<string, number> }> {
    const wards = new Map<string, { id: string; count: number; byStatus: Record<string, number> }>()
    for (const row of rows) {
      if (!row.wardId) continue
      const ward = wards.get(row.wardId) ?? { id: row.wardId, count: 0, byStatus: {} }
      ward.count += row._count._all
      ward.byStatus[row.surveyStatus] = (ward.byStatus[row.surveyStatus] ?? 0) + row._count._all
      wards.set(row.wardId, ward)
    }
    return [...wards.values()].sort((a, b) => b.count - a.count)
  }

  private buildMonthlyTrend(rows: PeriodCount[], months: number): Array<{ month: string; count: number }> {
    const now = new Date()
    const buckets: Array<{ key: string; month: string; count: number }> = []

    for (let i = months - 1; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`
      const label = d.toLocaleString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" })
      buckets.push({ key, month: label, count: 0 })
    }

    const index = new Map(buckets.map(b => [b.key, b]))
    for (const row of rows) {
      const bucket = index.get(row.period)
      if (bucket) bucket.count = row.count
    }

    return buckets.map(({ month, count }) => ({ month, count }))
  }

  async getOrganization(user: AuthenticatedUser) {
    const scope = resolveTenantScope(user.tenantRoles)
    const tenantWhere = buildTenantWhere(scope)
    const surveyWhere: Prisma.SurveyWhereInput = {
      deletedAt: null,
      ...(tenantWhere ?? {}),
    }

    const [surveyorRole, qcRole] = await Promise.all([
      this.prisma.db.role.findFirst({ where: { name: "SURVEYOR" }, select: { id: true } }),
      this.prisma.db.role.findFirst({ where: { name: "QC_SUPERVISOR" }, select: { id: true } }),
    ])

    const activeRoleWhere = (roleId: string | undefined): Prisma.UserTenantRoleWhereInput => ({
      roleId: roleId ?? "__none__",
      isActive: true,
      deactivatedAt: null,
      user: { isActive: true },
    })

    const [activeSurveyors, activeQcSupervisors, districtRows, ulbRows] = await Promise.all([
      surveyorRole
        ? this.prisma.db.userTenantRole.count({ where: activeRoleWhere(surveyorRole.id) })
        : Promise.resolve(0),
      qcRole ? this.prisma.db.userTenantRole.count({ where: activeRoleWhere(qcRole.id) }) : Promise.resolve(0),
      this.prisma.db.survey.groupBy({
        by: ["districtId"],
        where: surveyWhere,
        _count: { _all: true },
      }),
      this.prisma.db.survey.groupBy({
        by: ["ulbId"],
        where: surveyWhere,
        _count: { _all: true },
      }),
    ])

    return {
      activeSurveyors,
      activeQcSupervisors,
      districts: districtRows.length,
      municipalities: ulbRows.length,
    }
  }

  async getAnalytics(user: AuthenticatedUser) {
    const scope = resolveTenantScope(user.tenantRoles)
    const tenantWhere = buildTenantWhere(scope)
    const where: Prisma.SurveyWhereInput = {
      deletedAt: null,
      ...(tenantWhere ?? {}),
    }

    const tenantSql = buildTenantSql(scope)
    const perDay = (column: Prisma.Sql) => this.prisma.db.$queryRaw<PeriodCount[]>`
      SELECT to_char(${column}, 'YYYY-MM-DD') AS "period", COUNT(*)::int AS "count"
      FROM "surveys"
      WHERE "deletedAt" IS NULL AND ${tenantSql} AND ${column} >= ${start}
      GROUP BY 1
    `

    const now = new Date()
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 29))

    const [
      createdRows,
      approvedRows,
      rejectedRows,
      submittedByCreator,
      approvedByCreator,
      ulbRows,
      auditRows,
      activityRows,
    ] = await Promise.all([
      perDay(Prisma.sql`"createdAt"`),
      perDay(Prisma.sql`"approvedAt"`),
      perDay(Prisma.sql`"rejectedAt"`),
      this.prisma.db.survey.groupBy({
        by: ["createdById"],
        where: {
          ...where,
          surveyStatus: { in: ["SUBMITTED", "APPROVED", "REJECTED", "REOPENED"] },
        },
        _count: { _all: true },
        orderBy: { _count: { createdById: "desc" } },
        take: 8,
      }),
      this.prisma.db.survey.groupBy({
        by: ["createdById"],
        where: { ...where, qcStatus: "APPROVED" },
        _count: { _all: true },
      }),
      this.prisma.db.survey.groupBy({
        by: ["ulbId", "qcStatus"],
        where,
        _count: { _all: true },
      }),
      this.prisma.db.surveyAudit.groupBy({
        by: ["changedBy", "action"],
        where: {
          action: { in: ["APPROVED", "REJECTED"] },
          survey: where,
        },
        _count: { _all: true },
      }),
      this.prisma.db.surveyAudit.findMany({
        where: {
          action: "SUBMITTED",
          survey: where,
        },
        orderBy: { changedAt: "desc" },
        take: 6,
        select: {
          id: true,
          changedAt: true,
          changer: { select: { fullName: true, email: true } },
          survey: { select: { propertyId: true } },
        },
      }),
    ])

    const dailyTrend = this.buildDailyTrend(start, now, createdRows, approvedRows, rejectedRows)

    const approvedMap = new Map(approvedByCreator.map(r => [r.createdById, r._count._all]))
    const creatorIds = compactIds(submittedByCreator.map(row => row.createdById))
    const creators = creatorIds.length
      ? await this.prisma.db.user.findMany({
          where: { id: { in: creatorIds } },
          select: { id: true, fullName: true, email: true },
        })
      : []
    const creatorName = new Map(creators.map(u => [u.id, u.fullName || u.email]))

    const surveyorProductivity = submittedByCreator.map(row => ({
      name: creatorName.get(row.createdById) ?? "Unknown",
      submitted: row._count._all,
      approved: approvedMap.get(row.createdById) ?? 0,
    }))

    const ulbIds = compactIds(ulbRows.map(row => row.ulbId))
    const ulbs = ulbIds.length
      ? await this.prisma.db.ulb.findMany({
          where: { id: { in: ulbIds } },
          select: { id: true, name: true },
        })
      : []
    const ulbNames = new Map(ulbs.map(u => [u.id, u.name]))
    const ulbAgg = new Map<string, { approved: number; total: number }>()
    for (const row of ulbRows) {
      if (!row.ulbId) continue
      const current = ulbAgg.get(row.ulbId) ?? { approved: 0, total: 0 }
      current.total += row._count._all
      if (row.qcStatus === "APPROVED") current.approved += row._count._all
      ulbAgg.set(row.ulbId, current)
    }
    const municipalities = [...ulbAgg.entries()]
      .map(([id, stats]) => {
        const percent = stats.total > 0 ? Math.round((stats.approved / stats.total) * 100) : 0
        return {
          name: ulbNames.get(id) ?? "Unknown ULB",
          approved: stats.approved,
          target: stats.total,
          percent,
          accent: percent === 0 ? "muted" : percent >= 30 ? "amber" : "slate",
        }
      })
      .sort((a, b) => b.percent - a.percent)
      .slice(0, 8)

    const supervisorMap = new Map<string, { approved: number; rejected: number }>()
    for (const row of auditRows) {
      if (!row.changedBy) continue
      const current = supervisorMap.get(row.changedBy) ?? { approved: 0, rejected: 0 }
      if (row.action === "APPROVED") current.approved += row._count._all
      if (row.action === "REJECTED") current.rejected += row._count._all
      supervisorMap.set(row.changedBy, current)
    }
    const supervisorIds = [...supervisorMap.keys()]
    const supervisors = supervisorIds.length
      ? await this.prisma.db.user.findMany({
          where: { id: { in: supervisorIds } },
          select: { id: true, fullName: true, email: true },
        })
      : []
    const supervisorNames = new Map(supervisors.map(u => [u.id, u.fullName || u.email]))
    const qcSupervisors = [...supervisorMap.entries()]
      .map(([id, stats]) => ({
        name: supervisorNames.get(id) ?? "Unknown",
        approved: stats.approved,
        rejected: stats.rejected,
        status: stats.approved >= 100 ? ("High Throughput" as const) : undefined,
      }))
      .sort((a, b) => b.approved - a.approved)
      .slice(0, 8)

    // If no QC audits yet, still list active QC supervisors as zero rows
    if (qcSupervisors.length === 0) {
      const qcRole = await this.prisma.db.role.findFirst({ where: { name: "QC_SUPERVISOR" }, select: { id: true } })
      if (qcRole) {
        const qcUsers = await this.prisma.db.userTenantRole.findMany({
          where: { roleId: qcRole.id, isActive: true, deactivatedAt: null, user: { isActive: true } },
          take: 5,
          select: { user: { select: { fullName: true, email: true } } },
        })
        for (const row of qcUsers) {
          qcSupervisors.push({
            name: row.user.fullName || row.user.email,
            approved: 0,
            rejected: 0,
            status: undefined,
          })
        }
      }
    }

    const recentActivity = activityRows.map(row => ({
      id: row.id,
      title: `${row.survey.propertyId} submitted for QC`,
      actor: row.changer.fullName || row.changer.email,
      timestamp: row.changedAt.toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      }),
    }))

    return {
      dailyTrend,
      surveyorProductivity,
      qcSupervisors,
      municipalities,
      recentActivity,
    }
  }

  private buildDailyTrend(
    start: Date,
    end: Date,
    createdRows: PeriodCount[],
    approvedRows: PeriodCount[],
    rejectedRows: PeriodCount[]
  ): Array<{ date: string; created: number; approved: number; rejected: number }> {
    const buckets: Array<{ key: string; date: string; created: number; approved: number; rejected: number }> = []
    const cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()))
    const endDay = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()))

    while (cursor <= endDay) {
      const key = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, "0")}-${String(cursor.getUTCDate()).padStart(2, "0")}`
      const date = `${String(cursor.getUTCMonth() + 1).padStart(2, "0")}-${String(cursor.getUTCDate()).padStart(2, "0")}`
      buckets.push({ key, date, created: 0, approved: 0, rejected: 0 })
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    }

    const index = new Map(buckets.map(b => [b.key, b]))
    const fill = (rows: PeriodCount[], figure: "created" | "approved" | "rejected") => {
      for (const row of rows) {
        const bucket = index.get(row.period)
        if (bucket) bucket[figure] = row.count
      }
    }
    fill(createdRows, "created")
    fill(approvedRows, "approved")
    fill(rejectedRows, "rejected")

    return buckets.map(({ date, created, approved, rejected }) => ({ date, created, approved, rejected }))
  }
}
