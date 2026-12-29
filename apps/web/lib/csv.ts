/** Leading characters that make Excel, LibreOffice and Google Sheets evaluate a CSV cell as a formula. */
const FORMULA_PREFIX = /^[=+\-@\t\r]/
/** Signed numbers and phone numbers such as "+91 98765 43210" are data, not formulas. */
const SIGNED_NUMBER = /^[+-]?[\d\s.]+$/

/** Quoted CSV cell. Text that a spreadsheet would run as a formula gets a leading apostrophe. */
export function toCsvCell(value: unknown): string {
  const raw = value == null ? "" : String(value)
  const text = FORMULA_PREFIX.test(raw) && !SIGNED_NUMBER.test(raw.trim()) ? `'${raw}` : raw
  return `"${text.replaceAll('"', '""')}"`
}

export function toCsvDocument(headers: readonly string[], rows: ReadonlyArray<Record<string, unknown>>): string {
  return [
    headers.map((header) => toCsvCell(header)).join(","),
    ...rows.map((row) => headers.map((header) => toCsvCell(row[header])).join(",")),
  ].join("\n")
}

export function downloadTextFile(contents: string, filename: string, mimeType: string): void {
  const blob = new Blob([contents], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}
