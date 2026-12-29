import {
  AppHeader,
  Button,
  ConfirmSheet,
  DetailRow,
  ListGroup,
  ListRow,
  Notice,
  Screen,
  Section,
  Sheet,
  SkeletonList,
  StatusView,
  TextField,
} from "@/components/ui"
import { formatDateTime } from "@/lib/format-date"
import { useAction } from "@/lib/hooks/use-action"
import { useI18n } from "@/lib/i18n"
import { updateUser, type AdminUser } from "@/services/api/admin"
import { getApiErrorMessage } from "@/services/api/client"
import { spacing } from "@/theme"
import { roleDisplayName, tenantRoleCode, type AuthenticatedProfile } from "@/types/user"
import { useRouter } from "expo-router"
import { useState } from "react"
import { ScrollView, StyleSheet } from "react-native"
import { useInvalidateAdmin, useUser } from "./queries"
import { roleArea } from "./UserRow"

export function UserDetailScreen({ userId, profile }: { userId: string; profile: AuthenticatedProfile }) {
  const { t } = useI18n()
  const router = useRouter()
  const query = useUser(userId)
  const invalidate = useInvalidateAdmin()
  const action = useAction()
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const user = query.data

  if (!user) {
    return (
      <Screen padded={false}>
        <AppHeader title="User" onBack={() => router.back()} />
        {query.isPending ? (
          <SkeletonList rows={5} />
        ) : (
          <StatusView
            variant="error"
            title="Could not load this user"
            description={getApiErrorMessage(query.error)}
            actionLabel="Try again"
            onAction={() => void query.refetch()}
          />
        )}
      </Screen>
    )
  }

  const can = (permission: string) => profile.permissions.includes(permission)
  const roles = (user.tenantRoles ?? []).filter((role) => role.isActive)
  const working = roles.filter((role) => tenantRoleCode(role) !== "PENDING_APPROVAL")
  const isSelf = user.id === profile.id
  return (
    <Screen padded={false}>
      <AppHeader title={user.fullName || user.email} subtitle={user.email} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.body}>
        {!user.isActive ? (
          <Notice tone="danger" title="Account disabled" message="This person cannot sign in to the app." />
        ) : working.length === 0 ? (
          <Notice
            tone="warning"
            title="Waiting for access"
            message={
              user.requestedRole
                ? t("Requested role: {role}", { role: t(roleDisplayName(user.requestedRole)) })
                : "This person has not requested a role."
            }
          />
        ) : null}
        <Section
          title="Details"
          actionLabel={can("user:update") ? "Edit" : undefined}
          onAction={() => {
            action.clearError()
            setEditing(true)
          }}
        >
          <ListGroup>
            <DetailRow label="Name" value={user.fullName} />
            <DetailRow label="Email" value={user.email} />
            <DetailRow label="Mobile number" value={user.phone} />
            <DetailRow label="Joined" value={formatDateTime(user.createdAt)} />
            <DetailRow label="Last sign-in" value={formatDateTime(user.lastLoginAt)} />
          </ListGroup>
        </Section>
        <Section title="Role and area">
          {working.length > 0 ? (
            <ListGroup>
              {working.map((role) => (
                <ListRow
                  key={role.id}
                  icon="badge"
                  title={t(roleDisplayName(tenantRoleCode(role)))}
                  subtitle={roleArea(role, t("All wards")) ?? t("All areas")}
                />
              ))}
            </ListGroup>
          ) : null}
          {can("role:assign") && user.isActive ? (
            <Button
              title={working.length > 0 ? "Change role and area" : "Approve and assign role"}
              variant={working.length > 0 ? "secondary" : "primary"}
              onPress={() => router.push({ pathname: "/(app)/users/[id]/role", params: { id: user.id } })}
            />
          ) : null}
        </Section>
        {can("user:update") && !isSelf ? (
          <Button
            title={user.isActive ? (working.length > 0 ? "Disable account" : "Reject request") : "Enable account"}
            variant="secondary"
            onPress={() => {
              action.clearError()
              setConfirming(true)
            }}
          />
        ) : null}
      </ScrollView>
      <ConfirmSheet
        visible={confirming}
        title={user.isActive ? "Disable this account?" : "Enable this account?"}
        message={
          user.isActive
            ? "This person can no longer use the app or the web portal. Their surveys are kept. You can enable the account again."
            : "This person can sign in again with their current role."
        }
        confirmLabel={user.isActive ? "Disable account" : "Enable account"}
        destructive={user.isActive}
        busy={action.busy}
        error={action.error}
        onClose={() => setConfirming(false)}
        onConfirm={() =>
          void action.run(
            async () => {
              await updateUser(user.id, { isActive: !user.isActive })
              await invalidate()
            },
            () => setConfirming(false)
          )
        }
      />
      {editing ? <EditUserSheet user={user} onClose={() => setEditing(false)} /> : null}
    </Screen>
  )
}

function EditUserSheet({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const invalidate = useInvalidateAdmin()
  const action = useAction()
  const [name, setName] = useState(user.fullName)
  const [phone, setPhone] = useState(user.phone ?? "")
  const [showErrors, setShowErrors] = useState(false)
  return (
    <Sheet
      visible
      title="Edit user"
      onClose={onClose}
      footer={
        <Button
          title="Save changes"
          loading={action.busy}
          style={styles.flex}
          onPress={() => {
            if (!name.trim()) {
              setShowErrors(true)
              return
            }
            void action.run(async () => {
              await updateUser(user.id, { fullName: name.trim(), phone: phone.trim() || null })
              await invalidate()
            }, onClose)
          }}
        />
      }
    >
      {action.error ? <Notice tone="danger" message={action.error} /> : null}
      <TextField
        label="Name"
        required
        value={name}
        onChangeText={setName}
        maxLength={255}
        error={showErrors && !name.trim() ? "Required" : undefined}
      />
      <TextField label="Mobile number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={32} />
    </Sheet>
  )
}

const styles = StyleSheet.create({ flex: { flex: 1 }, body: { padding: spacing.lg, gap: spacing.xl } })
