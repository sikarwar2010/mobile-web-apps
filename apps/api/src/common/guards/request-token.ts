import { verifySessionToken, type ClerkInstance } from "./clerk-instance.js"

type Verified = ReturnType<typeof verifySessionToken>

/** Results live exactly as long as their request object, so nothing is trusted across requests. */
const verifiedByRequest = new WeakMap<object, Map<string, Verified>>()

/**
 * The throttler and the auth guard both need the verified token of the same request.
 * The first one verifies it and the second one gets the same outcome, including a rejection.
 */
export function verifyRequestToken(
  request: object,
  token: string,
  instance: ClerkInstance,
  clockSkewInMs: number
): Verified {
  let results = verifiedByRequest.get(request)
  if (!results) {
    results = new Map()
    verifiedByRequest.set(request, results)
  }
  const key = `${instance.name}:${token}`
  let result = results.get(key)
  if (!result) {
    result = verifySessionToken(token, instance, clockSkewInMs)
    results.set(key, result)
  }
  return result
}
