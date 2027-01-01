import pg from "pg"

export type QueryOperation = "select" | "insert" | "update" | "delete" | "transaction" | "other"

/** Receives timings only. SQL text and parameters never reach it, so nothing personal can end up in a metric. */
export type DatabaseObserver = {
  onQuery: (event: { operation: QueryOperation; seconds: number; failed: boolean }) => void
  onTransaction: (event: { outcome: "commit" | "rollback"; seconds: number }) => void
}

const LEADING_KEYWORD = /^\s*([a-z]+)/i

export function classifyStatement(sql: string): { operation: QueryOperation; keyword: string } {
  const keyword = LEADING_KEYWORD.exec(sql)?.[1]?.toLowerCase() ?? ""
  switch (keyword) {
    case "select":
    case "with":
      return { operation: "select", keyword }
    case "insert":
    case "update":
    case "delete":
      return { operation: keyword, keyword }
    case "begin":
    case "commit":
    case "rollback":
    case "savepoint":
    case "release":
      return { operation: "transaction", keyword }
    default:
      return { operation: "other", keyword }
  }
}

function statementText(config: unknown): string {
  if (typeof config === "string") return config
  if (typeof config === "object" && config !== null && "text" in config && typeof config.text === "string") {
    return config.text
  }
  return ""
}

type QueryCallback = (error: unknown, result: unknown) => void

/** A `pg` client that times every statement, including the ones inside transactions. */
export function createObservedClient(observer: DatabaseObserver): typeof pg.Client {
  class ObservedClient extends pg.Client {
    private transactionStartedAt: number | null = null

    private report(sql: string, startedAt: number, failed: boolean): void {
      const now = performance.now()
      const { operation, keyword } = classifyStatement(sql)
      observer.onQuery({ operation, seconds: (now - startedAt) / 1000, failed })
      if (keyword === "begin") {
        this.transactionStartedAt = failed ? null : startedAt
        return
      }
      const isEnd = keyword === "commit" || (keyword === "rollback" && !/^\s*rollback\s+to\b/i.test(sql))
      if (isEnd && this.transactionStartedAt !== null) {
        observer.onTransaction({
          outcome: keyword === "commit" && !failed ? "commit" : "rollback",
          seconds: (now - this.transactionStartedAt) / 1000,
        })
        this.transactionStartedAt = null
      }
    }

    // `pg` overloads `query` for promises, callbacks and streams; the wrapper forwards whichever was used.
    override query = ((...args: unknown[]): unknown => {
      const sql = statementText(args[0])
      const startedAt = performance.now()
      const last = args.at(-1)
      if (typeof last === "function") {
        const callback = last as QueryCallback
        args[args.length - 1] = (error: unknown, result: unknown) => {
          this.report(sql, startedAt, Boolean(error))
          callback(error, result)
        }
        return Reflect.apply(pg.Client.prototype.query, this, args)
      }
      const pending: unknown = Reflect.apply(pg.Client.prototype.query, this, args)
      if (pending instanceof Promise) {
        return pending.then(
          (result: unknown) => {
            this.report(sql, startedAt, false)
            return result
          },
          (error: unknown) => {
            this.report(sql, startedAt, true)
            throw error
          }
        )
      }
      return pending
    }) as typeof pg.Client.prototype.query
  }
  return ObservedClient
}
