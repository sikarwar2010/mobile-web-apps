import { ListRow, Pill } from "@/components/ui"
import { useI18n } from "@/lib/i18n"
import type { AdminUser } from "@/services/api/admin"
import { roleDisplayName, tenantRoleCode, type TenantRole } from "@/types/user"
import { useRouter } from "expo-router"

export function roleArea(role: TenantRole, allWards: string): string | null {
  if (!role.ulb) return role.district?.name ?? null
  return `${role.ulb.name} · ${role.ward ? `${role.ward.wardNumber} · ${role.ward.wardName}` : allWards}`
}

export function UserRow({ user }: { user: AdminUser }) {
  const { t } = useI18n()
  const router = useRouter()
  const first = user.tenantRoles[0]
  const code = first ? tenantRoleCode(first) : null
  const pending = !code || code === "PENDING_APPROVAL"
  const areas = user.tenantRoles.map((role) => roleArea(role, t("All wards"))).filter(Boolean)
  return (
    <ListRow
      title={user.fullName || user.email}
      subtitle={user.email}
      meta={
        pending
          ? user.requestedRole
            ? `${t("Requested role")}: ${t(roleDisplayName(user.requestedRole))}`
            : t("No role requested")
          : [t(roleDisplayName(code)), areas[0], areas.length > 1 ? `+${areas.length - 1}` : null]
              .filter(Boolean)
              .join(" · ")
      }
      right={
        !user.isActive ? (
          <Pill label={t("Disabled")} tone="danger" />
        ) : pending ? (
          <Pill label={t("Waiting")} tone="warning" />
        ) : undefined
      }
      onPress={() => router.push({ pathname: "/(app)/users/[id]", params: { id: user.id } })}
    />
  )
}
