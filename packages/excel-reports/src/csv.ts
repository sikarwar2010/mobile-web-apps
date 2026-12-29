/** Leading characters that make Excel, LibreOffice and Google Sheets evaluate a CSV cell as a formula. */
const FORMULA_PREFIX = /^[=+\-@\t\r]/
/** Signed numbers and phone numbers such as "+91 98765 43210" are data, not formulas. */
const SIGNED_NUMBER = /^[+-]?[\d\s.]+$/

function csvText(value: unknown): string {
  if (value == null) return ""
  if (typeof value === "string") return value
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return `${value}`
  if (value instanceof Date) return value.toISOString()
  // Prisma Decimal: toFixed() without digits keeps the stored precision and never uses exponents.
  if (typeof value === "object" && typeof (value as { toFixed?: unknown }).toFixed === "function") {
    return (value as { toFixed: (digits?: number) => string }).toFixed()
  }
  return ""
}

/** Quoted CSV cell. Text that a spreadsheet would run as a formula gets a leading apostrophe. */
export function toCsvCell(value: unknown): string {
  const raw = csvText(value)
  const text =
    typeof value === "string" && FORMULA_PREFIX.test(raw) && !SIGNED_NUMBER.test(raw.trim()) ? `'${raw}` : raw
  return `"${text.replaceAll('"', '""')}"`
}

export function toCsvDocument(headers: readonly string[], rows: ReadonlyArray<Record<string, unknown>>): string {
  return [headers.join(","), ...rows.map((row) => headers.map((header) => toCsvCell(row[header])).join(","))].join("\n")
}
