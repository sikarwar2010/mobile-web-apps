import type { NextFunction, Request, Response } from "express"
import {
  httpRequestDuration,
  httpRequestErrorsTotal,
  httpRequestsInFlight,
  httpRequestsTotal,
} from "./metrics.registry.js"

const KNOWN_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"])

/** Nginx's code for a client that left before the response was complete. It is never sent to anyone. */
const CLIENT_CLOSED_REQUEST = 499

/**
 * The template Express matched, such as `/surveys/:id`. Requests that matched nothing (unknown paths, CORS
 * preflights, unreadable bodies) share one label, so a scanner cannot create a time series per URL.
 */
export function routeTemplate(req: { route?: unknown }): string {
  const route = req.route
  if (typeof route === "object" && route !== null && "path" in route && typeof route.path === "string") {
    return route.path
  }
  return "unmatched"
}

function errorKind(status: number): string | null {
  if (status === CLIENT_CLOSED_REQUEST) return "client_closed"
  if (status === 429) return "throttled"
  if (status >= 500) return "server"
  return null
}

/**
 * Must be the first middleware, so that body parsing, guards, throttling, the controller and compression are all
 * inside the measured time. Each request is observed once: on `finish`, or on `close` when the client left early.
 */
export function httpMetricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const startedAt = process.hrtime.bigint()
  let recorded = false
  httpRequestsInFlight.inc()

  const record = (status: number) => {
    if (recorded) return
    recorded = true
    httpRequestsInFlight.dec()
    const method = KNOWN_METHODS.has(req.method) ? req.method : "OTHER"
    const route = routeTemplate(req)
    const seconds = Number(process.hrtime.bigint() - startedAt) / 1e9
    httpRequestDuration.observe({ method, route, status_class: `${Math.floor(status / 100)}xx` }, seconds)
    httpRequestsTotal.inc({ method, route, status: String(status) })
    const kind = errorKind(status)
    if (kind) httpRequestErrorsTotal.inc({ method, route, kind })
  }

  res.once("finish", () => record(res.statusCode))
  res.once("close", () => record(CLIENT_CLOSED_REQUEST))
  next()
}
