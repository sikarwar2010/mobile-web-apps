import {
  AppHeader,
  Button,
  IconButton,
  ListRow,
  Notice,
  Pill,
  Screen,
  SearchField,
  SelectField,
  Sheet,
  TextField,
} from "@/components/ui"
import { useAction } from "@/lib/hooks/use-action"
import { useI18n } from "@/lib/i18n"
import { saveGeography, type GeoDistrict, type GeoStatus, type GeoUlb, type GeoWard } from "@/services/api/admin"
import { colors, spacing } from "@/theme"
import { useRouter } from "expo-router"
import { useState, type ReactNode } from "react"
import { StyleSheet, View } from "react-native"
import { useGeography, useGeographyWards, useInvalidateAdmin } from "./queries"
import { QueryList } from "./QueryList"

const STATUS_LABEL: Record<GeoStatus, string> = { ACTIVE: "Active", DISABLED: "Disabled", ARCHIVED: "Archived" }
const ULB_TYPE_LABEL: Record<GeoUlb["ulbType"], string> = {
  MUNICIPAL_COUNCIL: "Municipal council",
  TOWN_PANCHAYAT: "Town panchayat",
}

export function StatusPill({ status }: { status: GeoStatus }) {
  const { t } = useI18n()
  return status === "ACTIVE" ? null : <Pill label={t(STATUS_LABEL[status])} tone="warning" />
}

export function StatusSelect({ value, onChange }: { value: GeoStatus; onChange: (next: GeoStatus) => void }) {
  const { t } = useI18n()
  return (
    <SelectField
      label="Status"
      required
      options={(Object.keys(STATUS_LABEL) as GeoStatus[]).map((status) => ({
        value: status,
        label: t(STATUS_LABEL[status]),
      }))}
      value={value}
      helper="Only active entries can be chosen in new surveys and assignments. Existing surveys keep their value."
      onChange={(next) => next && onChange(next as GeoStatus)}
    />
  )
}

/** Header, search and list shared by the settings screens. */
export function SettingsScreen({
  title,
  addLabel,
  onAdd,
  search,
  onSearch,
  children,
  filter,
}: {
  title: string
  addLabel?: string
  onAdd?: () => void
  search: string
  onSearch: (text: string) => void
  filter?: ReactNode
  children: ReactNode
}) {
  const router = useRouter()
  return (
    <Screen padded={false}>
      <AppHeader
        title={title}
        onBack={() => router.back()}
        right={onAdd && addLabel ? <IconButton icon="add" label={addLabel} onPress={onAdd} /> : undefined}
      />
      <View style={styles.tools}>
        {filter}
        <SearchField value={search} onChangeText={onSearch} placeholder="Search" />
      </View>
      {children}
    </Screen>
  )
}

export function EditSheet({
  title,
  valid,
  onSave,
  onClose,
  children,
}: {
  title: string
  valid: boolean
  onSave: () => Promise<unknown>
  onClose: () => void
  children: (showErrors: boolean) => ReactNode
}) {
  const action = useAction()
  const invalidate = useInvalidateAdmin()
  const [showErrors, setShowErrors] = useState(false)
  return (
    <Sheet
      visible
      title={title}
      onClose={onClose}
      footer={
        <Button
          title="Save"
          loading={action.busy}
          style={styles.flex}
          onPress={() => {
            setShowErrors(true)
            if (!valid) return
            void action.run(async () => {
              await onSave()
              await invalidate()
            }, onClose)
          }}
        />
      }
    >
      {action.error ? <Notice tone="danger" message={action.error} /> : null}
      {children(showErrors)}
    </Sheet>
  )
}

const matches = (needle: string, ...values: string[]) =>
  values.some((value) => value.toLowerCase().includes(needle.trim().toLowerCase()))

export function DistrictsScreen() {
  const { t } = useI18n()
  const geography = useGeography()
  const [search, setSearch] = useState("")
  const [editing, setEditing] = useState<GeoDistrict | "new" | null>(null)
  const states = geography.data ?? []
  const items = states.flatMap((state) => state.children).filter((item) => matches(search, item.name, item.code))
  return (
    <SettingsScreen
      title="Districts"
      addLabel="Add district"
      onAdd={() => setEditing("new")}
      search={search}
      onSearch={setSearch}
    >
      <QueryList
        items={items}
        query={geography}
        empty={{ title: "No districts found", icon: "map" }}
        renderItem={(item) => (
          <ListRow
            title={item.name}
            subtitle={`${item.code} · ${t("Cities and towns: {count}", { count: item.counts.ulbs })}`}
            right={<StatusPill status={item.status} />}
            onPress={() => setEditing(item)}
          />
        )}
      />
      {editing ? (
        <DistrictSheet
          district={editing === "new" ? null : editing}
          states={states.map((state) => ({ value: state.id, label: state.name }))}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </SettingsScreen>
  )
}

function DistrictSheet({
  district,
  states,
  onClose,
}: {
  district: GeoDistrict | null
  states: { value: string; label: string }[]
  onClose: () => void
}) {
  const [stateId, setStateId] = useState<string | null>(
    district?.parentId ?? (states.length === 1 ? states[0]!.value : null)
  )
  const [name, setName] = useState(district?.name ?? "")
  const [code, setCode] = useState(district?.code ?? "")
  const [status, setStatus] = useState<GeoStatus>(district?.status ?? "ACTIVE")
  const codeValid = /^[A-Z]{3}$/.test(code) || code === district?.code
  return (
    <EditSheet
      title={district ? "Edit district" : "Add district"}
      valid={Boolean(stateId && name.trim() && codeValid)}
      onClose={onClose}
      onSave={() =>
        saveGeography("districts", district?.id ?? null, {
          ...(district ? { status } : { stateId: stateId ?? "" }),
          name: name.trim(),
          // An unchanged legacy code is left out so it is not checked against today's format.
          ...(code === district?.code ? {} : { code }),
        })
      }
    >
      {(showErrors) => (
        <>
          <SelectField
            label="State"
            required
            disabled={district !== null}
            options={states}
            value={stateId}
            error={showErrors && !stateId ? "Required" : undefined}
            onChange={setStateId}
          />
          <TextField
            label="District name"
            required
            value={name}
            maxLength={200}
            onChangeText={setName}
            error={showErrors && !name.trim() ? "Required" : undefined}
          />
          <TextField
            label="District code"
            required
            value={code}
            maxLength={3}
            autoCapitalize="characters"
            onChangeText={(text) => setCode(text.toUpperCase())}
            helper="3 letters, for example MBD"
            error={showErrors && !codeValid ? "Enter exactly 3 letters" : undefined}
          />
          {district ? <StatusSelect value={status} onChange={setStatus} /> : null}
        </>
      )}
    </EditSheet>
  )
}

export function UlbsScreen() {
  const { t } = useI18n()
  const router = useRouter()
  const geography = useGeography()
  const [search, setSearch] = useState("")
  const [editing, setEditing] = useState<GeoUlb | "new" | null>(null)
  const districts = (geography.data ?? []).flatMap((state) => state.children)
  const districtName = new Map(districts.map((item) => [item.id, item.name]))
  const items = districts.flatMap((item) => item.children).filter((item) => matches(search, item.name, item.code))
  return (
    <SettingsScreen
      title="Cities and towns (ULBs)"
      addLabel="Add city or town"
      onAdd={() => setEditing("new")}
      search={search}
      onSearch={setSearch}
    >
      <QueryList
        items={items}
        query={geography}
        empty={{ title: "No cities or towns found", icon: "location-city" }}
        renderItem={(item) => (
          <ListRow
            title={item.name}
            subtitle={[item.code, districtName.get(item.parentId), t(ULB_TYPE_LABEL[item.ulbType])]
              .filter(Boolean)
              .join(" · ")}
            meta={t("Wards: {count}", { count: item.counts.geographicWards })}
            right={<StatusPill status={item.status} />}
            onPress={() => setEditing(item)}
          />
        )}
      />
      {editing ? (
        <UlbSheet
          ulb={editing === "new" ? null : editing}
          districts={districts.map((item) => ({ value: item.id, label: item.name }))}
          onClose={() => setEditing(null)}
          onPinCodes={(ulb) => {
            setEditing(null)
            router.push({ pathname: "/(app)/settings/pin-codes", params: { ulbId: ulb.id, name: ulb.name } })
          }}
        />
      ) : null}
    </SettingsScreen>
  )
}

function UlbSheet({
  ulb,
  districts,
  onClose,
  onPinCodes,
}: {
  ulb: GeoUlb | null
  districts: { value: string; label: string }[]
  onClose: () => void
  onPinCodes: (ulb: GeoUlb) => void
}) {
  const { t } = useI18n()
  const [districtId, setDistrictId] = useState<string | null>(ulb?.parentId ?? null)
  const [name, setName] = useState(ulb?.name ?? "")
  const [code, setCode] = useState(ulb?.code ?? "")
  const [type, setType] = useState<GeoUlb["ulbType"] | null>(ulb?.ulbType ?? null)
  const [status, setStatus] = useState<GeoStatus>(ulb?.status ?? "ACTIVE")
  return (
    <EditSheet
      title={ulb ? "Edit city or town" : "Add city or town"}
      valid={Boolean(districtId && name.trim() && code.trim() && type)}
      onClose={onClose}
      onSave={() =>
        saveGeography("ulbs", ulb?.id ?? null, {
          ...(ulb ? { status } : { districtId: districtId ?? "" }),
          name: name.trim(),
          ...(code.trim() === ulb?.code ? {} : { code: code.trim() }),
          type: type ?? "",
        })
      }
    >
      {(showErrors) => (
        <>
          <SelectField
            label="District"
            required
            disabled={ulb !== null}
            options={districts}
            value={districtId}
            error={showErrors && !districtId ? "Required" : undefined}
            onChange={setDistrictId}
          />
          <TextField
            label="Name"
            required
            value={name}
            maxLength={200}
            onChangeText={setName}
            error={showErrors && !name.trim() ? "Required" : undefined}
          />
          <TextField
            label="ULB code"
            required
            value={code}
            maxLength={64}
            onChangeText={setCode}
            helper="Used at the start of every Property ID in this city or town."
            error={showErrors && !code.trim() ? "Required" : undefined}
          />
          <SelectField
            label="Type"
            required
            options={(Object.keys(ULB_TYPE_LABEL) as GeoUlb["ulbType"][]).map((item) => ({
              value: item,
              label: t(ULB_TYPE_LABEL[item]),
            }))}
            value={type}
            error={showErrors && !type ? "Required" : undefined}
            onChange={(next) => setType(next as GeoUlb["ulbType"] | null)}
          />
          {ulb ? (
            <>
              <StatusSelect value={status} onChange={setStatus} />
              <Button title="PIN codes" variant="secondary" icon="markunread-mailbox" onPress={() => onPinCodes(ulb)} />
            </>
          ) : null}
        </>
      )}
    </EditSheet>
  )
}

export function WardsScreen() {
  const { t } = useI18n()
  const geography = useGeography()
  const [ulbId, setUlbId] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [editing, setEditing] = useState<GeoWard | "new" | null>(null)
  const wards = useGeographyWards(ulbId)
  const ulbs = (geography.data ?? []).flatMap((state) => state.children).flatMap((item) => item.children)
  return (
    <SettingsScreen
      title="Wards"
      addLabel="Add ward"
      onAdd={ulbId ? () => setEditing("new") : undefined}
      search={search}
      onSearch={setSearch}
      filter={
        <SelectField
          label="City / Town (ULB)"
          options={ulbs.map((item) => ({ value: item.id, label: item.name }))}
          value={ulbId}
          loading={geography.isPending}
          onRetry={geography.isError ? () => void geography.refetch() : undefined}
          error={geography.isError ? "Could not load cities and towns." : undefined}
          onChange={setUlbId}
        />
      }
    >
      {ulbId ? (
        <QueryList
          items={(wards.data ?? []).filter((item) => matches(search, item.name, item.wardNumber))}
          query={wards}
          empty={{ title: "No wards found", icon: "place" }}
          renderItem={(item) => (
            <ListRow
              title={`${item.wardNumber} · ${item.name}`}
              subtitle={item.kind === "ZERO" ? t("Reserved ward. It cannot be edited.") : null}
              right={<StatusPill status={item.status} />}
              onPress={item.kind === "ZERO" ? undefined : () => setEditing(item)}
            />
          )}
        />
      ) : (
        <View style={styles.hint}>
          <Notice tone="neutral" message="Choose a city or town to see its wards." />
        </View>
      )}
      {editing && ulbId ? (
        <WardSheet ward={editing === "new" ? null : editing} ulbId={ulbId} onClose={() => setEditing(null)} />
      ) : null}
    </SettingsScreen>
  )
}

function WardSheet({ ward, ulbId, onClose }: { ward: GeoWard | null; ulbId: string; onClose: () => void }) {
  const [number, setNumber] = useState(ward?.wardNumber ?? "")
  const [name, setName] = useState(ward?.name ?? "")
  const [status, setStatus] = useState<GeoStatus>(ward?.status ?? "ACTIVE")
  return (
    <EditSheet
      title={ward ? "Edit ward" : "Add ward"}
      valid={Boolean(number.trim() && name.trim())}
      onClose={onClose}
      onSave={() =>
        saveGeography("wards", ward?.id ?? null, {
          ...(ward ? { status } : { ulbId }),
          ...(number.trim() === ward?.wardNumber ? {} : { wardNumber: number.trim() }),
          wardName: name.trim(),
        })
      }
    >
      {(showErrors) => (
        <>
          <TextField
            label="Ward number"
            required
            value={number}
            maxLength={64}
            onChangeText={setNumber}
            error={showErrors && !number.trim() ? "Required" : undefined}
          />
          <TextField
            label="Ward name"
            required
            value={name}
            maxLength={200}
            onChangeText={setName}
            error={showErrors && !name.trim() ? "Required" : undefined}
          />
          {ward ? <StatusSelect value={status} onChange={setStatus} /> : null}
        </>
      )}
    </EditSheet>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  hint: { padding: spacing.lg },
  tools: {
    gap: spacing.md,
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
})
