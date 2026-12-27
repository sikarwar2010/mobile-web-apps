export interface DashboardKpi {
  id: string
  label: string
  value: number
  subtext: string
  icon: "clipboard" | "fileText" | "clock" | "calendar" | "checkCircle"
  tone: "slate" | "gray" | "amber" | "blue" | "emerald"
}

export interface QcOpsCard {
  id: string
  label: string
  value: number | string
  subtext: string
  accent: "amber" | "emerald" | "rose" | "neutral"
  badge?: string
  actionLabel?: string
  actionHref?: string
}

export interface OrgMiniCard {
  id: string
  label: string
  value: number
  subtext: string
  icon: "users" | "shieldCheck" | "mapPin" | "landmark"
}

export interface TrendPoint {
  date: string
  created: number
  approved: number
  rejected: number
}

export interface SurveyorProductivity {
  name: string
  submitted: number
  approved: number
}

export interface QcSupervisor {
  name: string
  approved: number
  rejected: number
  status?: "High Throughput"
}

export interface MunicipalityPerf {
  name: string
  approved: number
  target: number
  percent: number
  accent: "slate" | "amber" | "muted"
}

export interface ActivityItem {
  id: string
  title: string
  actor: string
  timestamp: string
}

export function formatDashboardNumber(value: number): string {
  return new Intl.NumberFormat("en-IN").format(value)
}

/** KPI and QC cards for the live `/dashboard/summary` response. */
export function buildSummaryView(summary: {
  totalSurveys: number
  draft: number
  pendingQc: number
  createdToday: number
  createdTodaySubmitted: number
  approvedQc: number
  rejections: number
  rejectionRate: number
  queueHealth: string
}): { kpis: DashboardKpi[]; qcOps: QcOpsCard[] } {
  const pendingFmt = formatDashboardNumber(summary.pendingQc)
  const approvedFmt = formatDashboardNumber(summary.approvedQc)

  return {
    kpis: [
      {
        id: "total",
        label: "Total Surveys",
        value: summary.totalSurveys,
        subtext: "All-time recorded",
        icon: "clipboard",
        tone: "slate",
      },
      {
        id: "draft",
        label: "Draft",
        value: summary.draft,
        subtext: "Not yet submitted",
        icon: "fileText",
        tone: "gray",
      },
      {
        id: "pending-qc",
        label: "Pending QC",
        value: summary.pendingQc,
        subtext: "Awaiting review",
        icon: "clock",
        tone: "amber",
      },
      {
        id: "created-today",
        label: "Created Today",
        value: summary.createdToday,
        subtext: `${formatDashboardNumber(summary.createdTodaySubmitted)} submitted today`,
        icon: "calendar",
        tone: "blue",
      },
      {
        id: "approved-qc",
        label: "Approved QC",
        value: summary.approvedQc,
        subtext: "QC passed successfully",
        icon: "checkCircle",
        tone: "emerald",
      },
    ],
    qcOps: [
      {
        id: "pending",
        label: "Pending Workload",
        value: summary.pendingQc,
        subtext: "Awaiting QC review",
        accent: "amber",
      },
      {
        id: "approvals",
        label: "Approvals",
        value: summary.approvedQc,
        subtext: "Total approved",
        accent: "emerald",
      },
      {
        id: "rejections",
        label: "Rejections",
        value: summary.rejections,
        subtext: `Rejection rate: ${summary.rejectionRate}%`,
        accent: "rose",
      },
      {
        id: "queue-health",
        label: "Queue Health",
        value: summary.queueHealth,
        subtext: `${pendingFmt} pending / ${approvedFmt} approved`,
        accent: summary.queueHealth === "Healthy" ? "emerald" : "amber",
        badge: summary.queueHealth,
        actionLabel: "Open QC Queue",
        actionHref: "/qc/registry",
      },
    ],
  }
}
