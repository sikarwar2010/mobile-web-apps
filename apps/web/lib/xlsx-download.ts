import type ExcelJSModule from "exceljs"

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

async function loadBrowserExcelJS(): Promise<typeof ExcelJSModule> {
  // The package default is the Node build, which pulls unzipper and @aws-sdk/client-s3.
  // Client Component SSR must use the documented browser bundle instead.
  const loaded = await import("exceljs/dist/exceljs.min.js")
  const exceljs = loaded.default ?? (loaded as unknown as typeof ExcelJSModule)
  if (!exceljs?.Workbook) {
    throw new Error("ExcelJS browser bundle failed to load")
  }
  return exceljs
}

export async function downloadXlsx(
  sheetName: string,
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>,
  filename: string
): Promise<void> {
  const ExcelJS = await loadBrowserExcelJS()
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet(sheetName)
  sheet.addRow([...headers])
  for (const row of rows) {
    sheet.addRow(row.map((value) => value ?? ""))
  }
  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: XLSX_MIME })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}
