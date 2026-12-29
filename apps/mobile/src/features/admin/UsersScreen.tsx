import { AppHeader, FilterChips, Screen, SearchField, TAB_EDGES } from "@/components/ui"
import { useDebounced } from "@/lib/hooks/use-debounced"
import { colors, spacing } from "@/theme"
import { useState } from "react"
import { StyleSheet, View } from "react-native"
import { useUsers } from "./queries"
import { QueryList } from "./QueryList"
import { UserRow } from "./UserRow"

const FILTERS = [
  { id: "all", label: "All" },
  { id: "SURVEYOR", label: "Surveyors" },
  { id: "FIELD_SUPERVISOR", label: "Supervisors" },
  { id: "QC_SUPERVISOR", label: "QC supervisors" },
  { id: "ADMIN", label: "Administrators" },
  { id: "PENDING_APPROVAL", label: "Waiting" },
  { id: "disabled", label: "Disabled" },
] as const
type FilterId = (typeof FILTERS)[number]["id"]

export function UsersScreen() {
  const [searchText, setSearchText] = useState("")
  const [filter, setFilter] = useState<FilterId>("all")
  const search = useDebounced(searchText.trim())
  const users = useUsers({
    ...(search ? { search } : {}),
    ...(filter === "disabled" ? { isActive: false } : filter === "all" ? {} : { roleName: filter }),
  })
  return (
    <Screen padded={false} edges={TAB_EDGES}>
      <AppHeader title="Users" />
      <View style={styles.tools}>
        <View style={styles.inset}>
          <SearchField value={searchText} onChangeText={setSearchText} placeholder="Search name, email or mobile" />
        </View>
        <FilterChips label="Role or status" options={FILTERS} value={filter} onChange={setFilter} />
      </View>
      <QueryList
        items={users.data?.pages.flatMap((page) => page.items) ?? []}
        query={users}
        empty={{ title: "No users found", icon: "person-search" }}
        renderItem={(user) => <UserRow user={user} />}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  tools: {
    gap: spacing.sm,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  inset: { paddingHorizontal: spacing.lg },
})
