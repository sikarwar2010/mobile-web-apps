import {
  AppHeader,
  Button,
  ConfirmSheet,
  IconButton,
  ListGroup,
  ListRow,
  Notice,
  Screen,
  Section,
  SelectField,
  SkeletonList,
  StatusView,
} from "@/components/ui"
import { useAction } from "@/lib/hooks/use-action"
import { useI18n } from "@/lib/i18n"
import { assignRole, type AdminUser, type Allotment } from "@/services/api/admin"
import { getApiErrorMessage } from "@/services/api/client"
import { colors, spacing } from "@/theme"
import { roleDisplayName, tenantRoleCode } from "@/types/user"
import { useRouter } from "expo-router"
import { useMemo, useState } from "react"
import { ScrollView, StyleSheet, View } from "react-native"
import { useGeography, useGeographyWards, useInvalidateAdmin, useRoles, useUser } from "./queries"

const FIELD_ROLES = ["SURVEYOR", "FIELD_SUPERVISOR", "QC_SUPERVISOR"]
const ASSIGNABLE = [...FIELD_ROLES, "ADMIN"]
const ALL_WARDS = "all"

type Area = Allotment & { label: string }

export function AssignRoleScreen({ userId }: { userId: string }) {
  const router = useRouter()
  const user = useUser(userId)
  const roles = useRoles()
  if (!user.data || !roles.data) {
    const failed = user.isError ? user : roles.isError ? roles : null
    return (
      <Screen padded={false}>
        <AppHeader title="Role and area" onBack={() => router.back()} />
        {failed ? (
          <StatusView
            variant="error"
            title="Could not load roles"
            description={getApiErrorMessage(failed.error)}
            actionLabel="Try again"
            onAction={() => void failed.refetch()}
          />
        ) : (
          <SkeletonList rows={4} />
        )}
      </Screen>
    )
  }
  return <AssignRoleForm key={user.data.id} user={user.data} roles={roles.data.items} />
}

function AssignRoleForm({ user, roles }: { user: AdminUser; roles: { id: string; name: string }[] }) {
  const { t } = useI18n()
  const router = useRouter()
  const geography = useGeography()
  const invalidate = useInvalidateAdmin()
  const action = useAction()
  const active = (user.tenantRoles ?? []).filter((role) => role.isActive)
  const current = active.map(tenantRoleCode).find((code) => ASSIGNABLE.includes(code))
  const [roleName, setRoleName] = useState<string | null>(
    current ?? (user.requestedRole && ASSIGNABLE.includes(user.requestedRole) ? user.requestedRole : null)
  )
  const [areas, setAreas] = useState<Area[]>(() =>
    active.flatMap((role) =>
      role.stateId && role.districtId && role.ulbId
        ? [
            {
              stateId: role.stateId,
              districtId: role.districtId,
              ulbId: role.ulbId,
              ...(role.wardId ? { wardId: role.wardId } : {}),
              label: `${role.ulb?.name ?? ""} · ${role.ward ? `${role.ward.wardNumber} · ${role.ward.wardName}` : t("All wards")}`,
            },
          ]
        : []
    )
  )
  const [districtId, setDistrictId] = useState<string | null>(null)
  const [ulbId, setUlbId] = useState<string | null>(null)
  const [wardId, setWardId] = useState<string | null>(null)
  const [showErrors, setShowErrors] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const wards = useGeographyWards(ulbId)
  const needsArea = roleName !== null && FIELD_ROLES.includes(roleName)
  const singleUlb = roleName === "QC_SUPERVISOR"

  const districts = useMemo(
    () =>
      (geography.data ?? []).flatMap((state) =>
        state.children.filter((item) => item.status === "ACTIVE").map((item) => ({ ...item, stateId: state.id }))
      ),
    [geography.data]
  )
  const district = districts.find((item) => item.id === districtId)
  const ulbs = (district?.children ?? []).filter((item) => item.status === "ACTIVE")
  const ulb = ulbs.find((item) => item.id === ulbId)

  const addArea = (nextWardId: string) => {
    if (!district || !ulb) return
    const ward = wards.data?.find((item) => item.id === nextWardId)
    const area: Area = {
      stateId: district.stateId,
      districtId: district.id,
      ulbId: ulb.id,
      ...(ward ? { wardId: ward.id } : {}),
      label: `${ulb.name} · ${ward ? `${ward.wardNumber} · ${ward.name}` : t("All wards")}`,
    }
    setAreas((prev) => {
      const others = singleUlb ? prev.filter((item) => item.ulbId === ulb.id) : prev
      // "All wards" already covers single wards of the same ULB, and the other way round it would widen access.
      const kept = others.filter((item) => item.ulbId !== ulb.id || (ward && item.wardId && item.wardId !== ward.id))
      return [...kept, area]
    })
    setWardId(null)
  }

  const role = roles.find((item) => item.name === roleName)
  const ready = Boolean(role) && (!needsArea || areas.length > 0)
  const save = () => {
    if (!role) return
    void action.run(
      async () => {
        await assignRole({
          userId: user.id,
          roleId: role.id,
          ...(needsArea
            ? {
                allotments: areas.map(({ stateId, districtId: d, ulbId: u, wardId: w }) => ({
                  stateId,
                  districtId: d,
                  ulbId: u,
                  ...(w ? { wardId: w } : {}),
                })),
              }
            : {}),
        })
        await invalidate()
      },
      () => {
        setConfirming(false)
        router.back()
      }
    )
  }

  return (
    <Screen padded={false}>
      <AppHeader title="Role and area" subtitle={user.fullName || user.email} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <SelectField
          label="Role"
          required
          options={roles
            .filter((item) => ASSIGNABLE.includes(item.name))
            .map((item) => ({ value: item.name, label: t(roleDisplayName(item.name)) }))}
          value={roleName}
          error={showErrors && !role ? "Required" : undefined}
          onChange={setRoleName}
        />
        {roleName === "ADMIN" ? (
          <Notice tone="warning" message="An administrator can see and change every area, user and setting." />
        ) : null}
        {needsArea ? (
          <Section title="Assigned area">
            {areas.length > 0 ? (
              <ListGroup>
                {areas.map((area) => (
                  <ListRow
                    key={`${area.ulbId}:${area.wardId ?? ALL_WARDS}`}
                    icon="place"
                    title={area.label}
                    right={
                      <IconButton
                        icon="close"
                        label="Remove area"
                        color={colors.danger}
                        onPress={() => setAreas((prev) => prev.filter((item) => item !== area))}
                      />
                    }
                  />
                ))}
              </ListGroup>
            ) : (
              <Notice
                tone={showErrors ? "danger" : "neutral"}
                message="Choose a district, city and ward below. This person sees surveys from these areas only."
              />
            )}
            <SelectField
              label="District"
              options={districts.map((item) => ({ value: item.id, label: item.name }))}
              value={districtId}
              loading={geography.isPending}
              error={geography.isError ? getApiErrorMessage(geography.error) : undefined}
              onRetry={geography.isError ? () => void geography.refetch() : undefined}
              onChange={(next) => {
                setDistrictId(next)
                setUlbId(null)
                setWardId(null)
              }}
            />
            <SelectField
              label="City / Town (ULB)"
              disabled={!district}
              options={ulbs.map((item) => ({ value: item.id, label: item.name }))}
              value={ulbId}
              onChange={(next) => {
                setUlbId(next)
                setWardId(null)
              }}
            />
            <SelectField
              label="Ward"
              disabled={!ulb}
              loading={Boolean(ulb) && wards.isPending}
              helper={ulb ? "Choosing a ward adds it to the list above." : undefined}
              options={[
                { value: ALL_WARDS, label: t("All wards") },
                ...(wards.data ?? [])
                  .filter((item) => item.status === "ACTIVE" && item.kind !== "ZERO")
                  .map((item) => ({ value: item.id, label: `${item.wardNumber} · ${item.name}` })),
              ]}
              value={wardId}
              onChange={(next) => {
                if (next) addArea(next)
              }}
            />
          </Section>
        ) : null}
      </ScrollView>
      <View style={styles.footer}>
        <Button
          title="Save role"
          onPress={() => {
            setShowErrors(true)
            if (ready) setConfirming(true)
          }}
        />
      </View>
      <ConfirmSheet
        visible={confirming}
        title={t("Make {name} {role}?", {
          name: user.fullName || user.email,
          role: roleName ? t(roleDisplayName(roleName)) : "",
        })}
        message="This replaces every role and area this person has now."
        confirmLabel="Save role"
        busy={action.busy}
        error={action.error}
        onConfirm={save}
        onClose={() => setConfirming(false)}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  body: { padding: spacing.lg, gap: spacing.xl },
  footer: { padding: spacing.lg, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
})
