/** Load tests create and change data, so they only ever run against a local database made for them. */
export function requirePerfDatabase(raw) {
  if (!raw) throw new Error("Set PERF_DATABASE_URL to an isolated database")
  const url = new URL(raw)
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
  if (!local || !/(^|_)perf$/.test(url.pathname.slice(1))) {
    throw new Error("Refusing to run: PERF_DATABASE_URL must be a local database whose name ends in _perf")
  }
  return raw
}
