"use client"

import { StatusBadge } from "@/components/shared/page-elements"
import { useNotificationMutations, useNotificationUnreadCount, useNotifications } from "@/hooks/use-api"
import { getApiErrorMessage } from "@/lib/api/client"
import { useI18n } from "@/lib/i18n/i18n-provider"
import { Button } from "@workspace/ui/components/button"
import { Popover, PopoverContent, PopoverTrigger } from "@workspace/ui/components/popover"
import { ScrollArea } from "@workspace/ui/components/scroll-area"
import { Tooltip, TooltipContent, TooltipTrigger } from "@workspace/ui/components/tooltip"
import { Bell } from "lucide-react"
import Link from "next/link"
import { useState } from "react"

export function NotificationsPopover() {
  const { t } = useI18n()
  const [read, setRead] = useState<"all" | "unread" | "read">("all")
  const { data, isLoading, isError, error, refetch } = useNotifications(1, read)
  const unreadQuery = useNotificationUnreadCount()
  const { markRead, markAllRead } = useNotificationMutations()
  const items = data?.items ?? []
  const count = unreadQuery.data ?? 0

  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="relative size-9 cursor-pointer rounded-lg text-slate-600 transition-colors duration-200 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-50"
              aria-label={count > 0 ? `${t("Notifications")}, ${count} unread` : t("Notifications")}
            >
              <Bell className="size-4" />
              {count > 0 ? (
                <span className="absolute top-1.5 right-1.5 flex size-4 items-center justify-center rounded-full bg-indigo-600 text-[9px] font-semibold text-white dark:bg-indigo-500">
                  {count > 9 ? "9+" : count}
                </span>
              ) : null}
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">{t("Notifications")}</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="w-80 border-slate-100 p-0 shadow-lg dark:border-slate-800">
        <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2.5 dark:border-slate-800">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-50">{t("Notifications")}</p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            disabled={count === 0 || markAllRead.isPending}
            onClick={() => markAllRead.mutate()}
          >
            {t("Mark all as read")}
          </Button>
        </div>
        <div className="flex gap-1 border-b border-slate-100 px-3 py-2 dark:border-slate-800">
          {(["all", "unread", "read"] as const).map((value) => (
            <Button
              key={value}
              type="button"
              size="sm"
              variant={read === value ? "secondary" : "ghost"}
              className="h-7 px-2 text-xs capitalize"
              onClick={() => setRead(value)}
            >
              {t(value === "all" ? "All" : value === "unread" ? "Unread" : "Read")}
            </Button>
          ))}
        </div>
        <ScrollArea className="h-72">
          <div className="space-y-0.5 p-1.5">
            {isLoading ? (
              <p className="px-2 py-6 text-center text-sm text-slate-500 dark:text-slate-400">Loading…</p>
            ) : null}
            {isError ? (
              <div className="space-y-2 px-2 py-6 text-center">
                <p className="text-sm text-destructive">{getApiErrorMessage(error)}</p>
                <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
                  Retry
                </Button>
              </div>
            ) : null}
            {!isLoading && !isError && items.length === 0 ? (
              <p className="px-2 py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                {t("No recent activity")}
              </p>
            ) : null}
            {items.map((n) => {
              const href = n.surveyId ? `/surveys/${n.surveyId}` : "/surveys"
              return (
                <Link
                  key={n.id}
                  href={href}
                  className={`block cursor-pointer rounded-lg px-2.5 py-2 transition-colors duration-200 hover:bg-slate-100 dark:hover:bg-slate-800 ${n.isRead ? "opacity-70" : ""}`}
                  onClick={() => {
                    if (!n.isRead) markRead.mutate(n.id)
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="line-clamp-2 text-sm text-slate-900 dark:text-slate-50">{n.message}</p>
                    {n.surveyStatus ? <StatusBadge status={n.surveyStatus} /> : null}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {new Date(n.changedAt).toLocaleString("en-GB", { timeZone: "Asia/Kolkata" })}
                  </p>
                </Link>
              )
            })}
          </div>
        </ScrollArea>
      </PopoverContent>
    </Popover>
  )
}
