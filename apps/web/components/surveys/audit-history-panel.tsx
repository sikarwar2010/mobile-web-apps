"use client"

import type { SurveyAuditHistoryItem } from "@/lib/api/types"
import { useI18n } from "@/lib/i18n/i18n-provider"
import { Button } from "@workspace/ui/components/button"
import { useMemo, useState } from "react"

const EVENT_FILTERS = [
  { value: "", label: "All" },
  { value: "SURVEY_CREATED", label: "Created" },
  { value: "SURVEY_UPDATED", label: "Updated" },
  { value: "SURVEY_SUBMITTED", label: "Submitted" },
  { value: "SURVEY_RESUBMITTED", label: "Resubmitted" },
  { value: "QC_REVIEWED", label: "QC reviewed" },
  { value: "SURVEY_REJECTED", label: "Rejected" },
  { value: "SURVEY_APPROVED", label: "Approved" },
  { value: "SURVEY_REOPENED", label: "Reopened" },
  { value: "SURVEY_IMPORTED", label: "Imported" },
  { value: "SURVEY_DELETED", label: "Deleted" },
]

export function AuditHistoryPanel({
  items,
  status,
  errorMessage,
  eventType,
  onEventTypeChange,
  page,
  totalPages,
  onPageChange,
}: {
  items: SurveyAuditHistoryItem[]
  status: "loading" | "error" | "success"
  errorMessage?: string | null
  eventType: string
  onEventTypeChange: (value: string) => void
  page: number
  totalPages: number
  onPageChange: (page: number) => void
}) {
  const { t } = useI18n()
  const [expanded, setExpanded] = useState<string | null>(null)
  const rows = useMemo(() => items, [items])

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-slate-900 dark:text-slate-50">{t("Audit History")}</p>
        <select
          className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
          value={eventType}
          onChange={(event) => onEventTypeChange(event.target.value)}
          aria-label="Filter audit events"
        >
          {EVENT_FILTERS.map((filter) => (
            <option key={filter.value || "all"} value={filter.value}>
              {filter.label}
            </option>
          ))}
        </select>
      </div>
      {status === "loading" ? (
        <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-slate-500">
          Loading audit history…
        </p>
      ) : null}
      {status === "error" ? (
        <p className="rounded-lg border border-dashed border-destructive/40 px-4 py-8 text-center text-sm text-destructive">
          {errorMessage?.trim() || "Could not load audit history. Try refreshing the page."}
        </p>
      ) : null}
      {status === "success" && rows.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-slate-500">
          No audit history yet.
        </p>
      ) : null}
      {status === "success" && rows.length > 0 ? (
        <ol className="space-y-2">
          {rows.map((row, index) => {
            const key = row.id ?? `${row.when}-${index}`
            const canExpand = Boolean(row.details && row.details !== "—") || Boolean(row.groupedEntries?.length)
            return (
              <li key={key} className="rounded-lg border border-slate-100 px-3 py-2 dark:border-slate-800">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-50">{row.action}</p>
                    <p className="text-xs text-slate-500">
                      {row.actor} · {row.role ?? "—"} · {row.source ?? "—"}
                    </p>
                    {row.reason ? <p className="mt-1 text-xs text-destructive">Reason: {row.reason}</p> : null}
                  </div>
                  <p className="text-xs text-slate-500">{row.when}</p>
                </div>
                {canExpand ? (
                  <button
                    type="button"
                    className="mt-1 text-xs text-indigo-600 hover:underline"
                    onClick={() => setExpanded(expanded === key ? null : key)}
                  >
                    {expanded === key ? "Hide details" : "Show details"}
                  </button>
                ) : null}
                {expanded === key ? (
                  <div className="mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                    <p>{row.details}</p>
                    {row.groupedEntries?.map((entry, entryIndex) => (
                      <p key={`${key}-${entryIndex}`}>
                        {entry.when}: {entry.details && entry.details !== "—" ? entry.details : entry.action}
                      </p>
                    ))}
                  </div>
                ) : null}
              </li>
            )
          })}
        </ol>
      ) : null}
      {totalPages > 1 ? (
        <div className="flex items-center justify-end gap-2">
          <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
            Previous
          </Button>
          <span className="text-xs text-slate-500">
            {page} / {totalPages}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
          >
            Next
          </Button>
        </div>
      ) : null}
    </div>
  )
}
