import { assignmentGeoLabels, primaryAssignment } from "@/components/admin/user-badges"
import type { AuthenticatedProfile } from "@/lib/api/types"
import { downloadTextFile, toCsvDocument } from "@/lib/csv"
import { downloadXlsx } from "@/lib/xlsx-download"

const USER_EXPORT_HEADERS = [
  "Name",
  "Mobile",
  "Email",
  "Role",
  "State",
  "District",
  "ULB",
  "Ward",
  "Status",
  "Last Login",
] as const

function userExportRows(users: AuthenticatedProfile[]): Array<Record<(typeof USER_EXPORT_HEADERS)[number], string>> {
  return users.map((u) => {
    const a = primaryAssignment(u.tenantRoles)
    const geo = assignmentGeoLabels(a)
    return {
      Name: u.fullName,
      Mobile: u.phone ?? "",
      Email: u.email,
      Role: a?.role?.name ?? a?.roleName ?? "",
      State: geo.state,
      District: geo.district,
      ULB: geo.ulb,
      Ward: geo.ward,
      Status: u.isActive ? "Active" : "Disabled",
      "Last Login": u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : "",
    }
  })
}

export async function exportUsers(users: AuthenticatedProfile[], format: "xlsx" | "csv"): Promise<void> {
  const rows = userExportRows(users)
  if (format === "csv") {
    downloadTextFile(toCsvDocument(USER_EXPORT_HEADERS, rows), "users-export.csv", "text/csv;charset=utf-8")
    return
  }
  await downloadXlsx(
    "Users",
    USER_EXPORT_HEADERS,
    rows.map((row) => USER_EXPORT_HEADERS.map((header) => row[header])),
    "users-export.xlsx"
  )
}
