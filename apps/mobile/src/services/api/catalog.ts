import { FORM_CATALOG_CODES, type FormCatalogCode } from "@workspace/validation"
import { apiGet, isApiClientError } from "./client"

export type FormCatalog = FormCatalogCode

export type CatalogOption = {
  value: string
  label: string
}

type CatalogEntry = {
  code: string
  name: string
  status?: string
}

type CatalogPage = {
  items: CatalogEntry[]
}

async function listActiveCatalogOptions(categoryCode: string): Promise<CatalogOption[]> {
  const page = await apiGet<CatalogPage>(
    `/configuration/categories/${encodeURIComponent(categoryCode)}/entries?status=ACTIVE&limit=200&page=1`
  )
  return page.items
    .filter((entry) => entry.status === undefined || entry.status === "ACTIVE")
    .map(toOption)
}

export type FormCatalogs = Partial<Record<FormCatalog, CatalogOption[]>>

const toOption = (entry: CatalogEntry): CatalogOption => ({ value: entry.code, label: entry.name })

/** Active rows of every form catalog. Survey fields store `code` (the Prisma enum), not the display name. */
export async function listFormCatalogs(): Promise<FormCatalogs> {
  try {
    const catalogs = await apiGet<Partial<Record<FormCatalog, CatalogEntry[]>>>("/configuration/form-catalogs")
    return Object.fromEntries(FORM_CATALOG_CODES.map((code) => [code, (catalogs[code] ?? []).map(toOption)]))
  } catch (error) {
    if (!isApiClientError(error) || error.statusCode !== 404) throw error
    // An API released before this endpoint existed still serves each catalog on its own.
    const lists = await Promise.all(FORM_CATALOG_CODES.map((code) => listActiveCatalogOptions(code)))
    return Object.fromEntries(FORM_CATALOG_CODES.map((code, index) => [code, lists[index]]))
  }
}

export function catalogLoadMessage(error: unknown): string {
  if (!isApiClientError(error)) return "Unable to load options."
  if (error.statusCode === 403) return "You do not have permission to access these options."
  if (error.kind === "network" || error.kind === "timeout") return "Unable to load options."
  if (error.statusCode >= 500) return "Unable to load data. Try again."
  return error.message || "Unable to load options."
}
