"use client"

import { useCurrentUser } from "@/hooks/use-api"
import { apiPost, getApiErrorMessage } from "@/lib/api/client"
import { useI18n } from "@/lib/i18n/i18n-provider"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Button } from "@workspace/ui/components/button"

/** The API accepts only these two, and only while the account waits for approval. Asking never grants access. */
const ROLES = [
  { value: "SURVEYOR", label: "Surveyor" },
  { value: "FIELD_SUPERVISOR", label: "Supervisor" },
] as const

/** Lets a new account say which role it needs, as the mobile app does. */
export function RoleRequest() {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const { data: profile } = useCurrentUser()
  const request = useMutation({
    mutationFn: (requestedRole: (typeof ROLES)[number]["value"]) => apiPost("/users/sync", { requestedRole }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["users", "me"] }),
  })

  // Someone with a role who lacks dashboard access does not need to ask for one here.
  if (!profile || profile.permissions.length > 0) return null
  const chosen = ROLES.find((role) => role.value === profile.requestedRole)
  return (
    <div className="space-y-2">
      <p className="text-sm">{chosen ? `${t("Requested role")}: ${t(chosen.label)}` : t("Choose the role you need")}</p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {ROLES.filter((role) => role !== chosen).map((role) => (
          <Button
            key={role.value}
            type="button"
            variant="outline"
            size="sm"
            className="rounded-xl"
            disabled={request.isPending}
            onClick={() => request.mutate(role.value)}
          >
            {chosen ? `${t("Change to")} ${t(role.label)}` : t(role.label)}
          </Button>
        ))}
      </div>
      {request.isError ? (
        <p role="alert" className="text-xs text-destructive">
          {getApiErrorMessage(request.error)}
        </p>
      ) : null}
    </div>
  )
}
