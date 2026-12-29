import { AppHeader, Button, ConfirmSheet, IconButton, ListRow, Notice, Screen, TextField } from "@/components/ui"
import { useUlbPinCodes } from "@/features/surveys/hooks/queries"
import { useAction } from "@/lib/hooks/use-action"
import { useI18n } from "@/lib/i18n"
import {
  addPinCode,
  createCatalogEntry,
  removePinCode,
  updateCatalogEntry,
  type CatalogEntry,
  type GeoStatus,
} from "@/services/api/admin"
import { colors, spacing } from "@/theme"
import { useRouter } from "expo-router"
import { useState } from "react"
import { StyleSheet, View } from "react-native"
import { EditSheet, SettingsScreen, StatusPill, StatusSelect } from "./geography-screens"
import { useCategories, useCategoryEntries, useInvalidateAdmin } from "./queries"
import { QueryList } from "./QueryList"

export const ASSESSMENT_YEAR_CATEGORY = "ASSESSMENT_YEAR"

export function MasterDataScreen() {
  const { t } = useI18n()
  const router = useRouter()
  const categories = useCategories()
  const [search, setSearch] = useState("")
  const items = (categories.data ?? [])
    .filter((item) => item.code !== ASSESSMENT_YEAR_CATEGORY)
    .filter((item) => item.name.toLowerCase().includes(search.trim().toLowerCase()))
  return (
    <SettingsScreen title="Master data" search={search} onSearch={setSearch}>
      <QueryList
        items={items}
        query={categories}
        empty={{ title: "No lists found", icon: "list-alt" }}
        renderItem={(item) => (
          <ListRow
            title={item.name}
            subtitle={t("Entries: {count}", { count: item._count.entries })}
            onPress={() =>
              router.push({ pathname: "/(app)/settings/entries", params: { code: item.code, name: item.name } })
            }
          />
        )}
      />
    </SettingsScreen>
  )
}

export function CatalogEntriesScreen({ code, title }: { code: string; title: string }) {
  const entries = useCategoryEntries(code)
  const [search, setSearch] = useState("")
  const [editing, setEditing] = useState<CatalogEntry | "new" | null>(null)
  const needle = search.trim().toLowerCase()
  const items = (entries.data?.items ?? []).filter(
    (item) => item.name.toLowerCase().includes(needle) || item.code.toLowerCase().includes(needle)
  )
  return (
    <SettingsScreen
      title={title}
      addLabel="Add entry"
      onAdd={() => setEditing("new")}
      search={search}
      onSearch={setSearch}
    >
      <QueryList
        items={items}
        query={entries}
        empty={{ title: "No entries found", icon: "list-alt" }}
        renderItem={(item) => (
          <ListRow
            title={item.name}
            subtitle={item.code}
            meta={item.description}
            right={<StatusPill status={item.status} />}
            onPress={() => setEditing(item)}
          />
        )}
      />
      {editing ? (
        <EntrySheet categoryCode={code} entry={editing === "new" ? null : editing} onClose={() => setEditing(null)} />
      ) : null}
    </SettingsScreen>
  )
}

function EntrySheet({
  categoryCode,
  entry,
  onClose,
}: {
  categoryCode: string
  entry: CatalogEntry | null
  onClose: () => void
}) {
  const [code, setCode] = useState(entry?.code ?? "")
  const [name, setName] = useState(entry?.name ?? "")
  const [description, setDescription] = useState(entry?.description ?? "")
  const [status, setStatus] = useState<GeoStatus>(entry?.status ?? "ACTIVE")
  return (
    <EditSheet
      title={entry ? "Edit entry" : "Add entry"}
      valid={Boolean(code.trim() && name.trim())}
      onClose={onClose}
      onSave={() =>
        entry
          ? updateCatalogEntry(entry.id, { name: name.trim(), description: description.trim(), status })
          : createCatalogEntry({
              categoryCode,
              code: code.trim(),
              name: name.trim(),
              ...(description.trim() ? { description: description.trim() } : {}),
            })
      }
    >
      {(showErrors) => (
        <>
          {entry ? null : (
            <Notice
              tone="neutral"
              message="The survey form accepts a new code only after the app and server support it."
            />
          )}
          <TextField
            label="Code"
            required
            value={code}
            editable={entry === null}
            autoCapitalize="characters"
            onChangeText={setCode}
            error={showErrors && !code.trim() ? "Required" : undefined}
          />
          <TextField
            label="Name"
            required
            value={name}
            onChangeText={setName}
            error={showErrors && !name.trim() ? "Required" : undefined}
          />
          <TextField label="Description" value={description} onChangeText={setDescription} multiline />
          {entry ? <StatusSelect value={status} onChange={setStatus} /> : null}
        </>
      )}
    </EditSheet>
  )
}

export function PinCodesScreen({ ulbId, name }: { ulbId: string; name: string }) {
  const router = useRouter()
  const pins = useUlbPinCodes(ulbId)
  const invalidate = useInvalidateAdmin()
  const add = useAction()
  const remove = useAction()
  const [code, setCode] = useState("")
  const [showErrors, setShowErrors] = useState(false)
  const [deleting, setDeleting] = useState<{ id: string; code: string } | null>(null)
  const valid = /^\d{6}$/.test(code)
  return (
    <Screen padded={false} keyboard>
      <AppHeader title="PIN codes" subtitle={name} onBack={() => router.back()} />
      <View style={styles.form}>
        {add.error ? <Notice tone="danger" message={add.error} /> : null}
        <TextField
          label="New PIN code"
          value={code}
          maxLength={6}
          keyboardType="number-pad"
          onChangeText={(text) => setCode(text.replace(/\D/g, ""))}
          error={showErrors && !valid ? "Enter 6 digits" : undefined}
        />
        <Button
          title="Add PIN code"
          variant="secondary"
          loading={add.busy}
          onPress={() => {
            setShowErrors(true)
            if (!valid) return
            void add.run(
              async () => {
                await addPinCode(ulbId, code)
                await invalidate()
              },
              () => {
                setCode("")
                setShowErrors(false)
              }
            )
          }}
        />
      </View>
      <QueryList
        items={pins.data ?? []}
        query={pins}
        empty={{ title: "No PIN codes yet", icon: "markunread-mailbox" }}
        renderItem={(item) => (
          <ListRow
            title={item.code}
            right={
              <IconButton
                icon="delete-outline"
                label={`Delete ${item.code}`}
                color={colors.danger}
                onPress={() => {
                  remove.clearError()
                  setDeleting(item)
                }}
              />
            }
          />
        )}
      />
      <ConfirmSheet
        visible={deleting !== null}
        title="Delete this PIN code?"
        message="It can no longer be chosen in surveys. Surveys that already use it keep it."
        confirmLabel="Delete PIN code"
        destructive
        busy={remove.busy}
        error={remove.error}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          if (!deleting) return
          void remove.run(
            async () => {
              await removePinCode(ulbId, deleting.id)
              await invalidate()
            },
            () => setDeleting(null)
          )
        }}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  form: {
    gap: spacing.md,
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
})
