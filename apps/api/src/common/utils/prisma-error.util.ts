type ErrorWithMeta = { code?: unknown; meta?: unknown }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

export function prismaErrorCode(error: unknown): string | null {
  const code = isRecord(error) ? (error as ErrorWithMeta).code : undefined
  return typeof code === "string" && /^P\d{4}$/.test(code) ? code : null
}

/**
 * Columns of a violated unique constraint. Prisma 7 with a driver adapter reports them in
 * `meta.driverAdapterError.cause.constraint.fields`, quoted when the column is camelCase;
 * engine-based clients used `meta.target`.
 */
export function prismaUniqueFields(error: unknown): string[] {
  if (prismaErrorCode(error) !== "P2002") return []
  const meta = (error as ErrorWithMeta).meta
  if (!isRecord(meta)) return []
  const adapterError = isRecord(meta.driverAdapterError) ? meta.driverAdapterError : undefined
  const cause = isRecord(adapterError?.cause) ? adapterError.cause : undefined
  const constraint = isRecord(cause?.constraint) ? cause.constraint : undefined
  const raw = constraint?.fields ?? meta.target
  const fields = Array.isArray(raw) ? raw : [raw]
  return fields.filter((field): field is string => typeof field === "string").map(field => field.replaceAll('"', ""))
}
