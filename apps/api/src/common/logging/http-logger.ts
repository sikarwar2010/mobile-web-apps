import type { IncomingMessage, ServerResponse } from "node:http"
import { randomUUID } from "node:crypto"
import { pinoHttp, type HttpLogger, type Options } from "pino-http"

type LogDestination = { write: (line: string) => void }

/** Request headers that hold credentials: Clerk session tokens, ULB API keys, webhook signatures. */
const CREDENTIAL_HEADERS = ["authorization", "cookie", "x-api-key", "x-etl-secret", "svix-signature"]

const SECRET_QUERY_PARAM = /([?&](?:token|signature|x-amz-[a-z-]+)=)[^&#]*/gi

/** Hides the values of query parameters that carry a token, such as the demand-notice print token. */
export function redactUrl(url: string): string {
  return url.replace(SECRET_QUERY_PARAM, "$1[redacted]")
}

export function createHttpLogger(level: string, destination?: LogDestination): HttpLogger {
  const options: Options<IncomingMessage, ServerResponse> = {
    level,
    redact: {
      paths: [...CREDENTIAL_HEADERS.map(name => `req.headers["${name}"]`), 'res.headers["set-cookie"]'],
      censor: "[redacted]",
    },
    serializers: {
      // pino-http passes the output of its standard serializer, so only the URL and parsed query need work.
      req: (req: { url?: string; query?: unknown }) => ({
        ...req,
        url: req.url === undefined ? undefined : redactUrl(req.url),
        query: undefined,
      }),
    },
    genReqId: (req, res) => {
      const header = req.headers["x-request-id"]
      const fromHeader = Array.isArray(header) ? header[0] : header
      const requestId = typeof fromHeader === "string" && fromHeader.length > 0 ? fromHeader : randomUUID()
      res.setHeader("x-request-id", requestId)
      return requestId
    },
  }
  return destination ? pinoHttp(options, destination) : pinoHttp(options)
}
