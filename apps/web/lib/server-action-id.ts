/**
 * Server Action ID format comes from the installed Next.js helper.
 * Do not hardcode the length here; 16.5.3 currently uses 42.
 */
import { SERVER_REFERENCE_ID_LENGTH, mightBeServerReferenceId } from "next/dist/shared/lib/server-reference-info.js"

export { SERVER_REFERENCE_ID_LENGTH, mightBeServerReferenceId }

export function readServerActionId(headerValue: string | null): string | null {
  if (headerValue === null) return null
  const trimmed = headerValue.trim()
  return trimmed.length > 0 ? trimmed : null
}

/** True when a Next-Action header is present and is not a Next.js server-reference ID. */
export function isMalformedServerActionHeader(headerValue: string | null): boolean {
  const actionId = readServerActionId(headerValue)
  if (actionId === null) return headerValue !== null
  return !mightBeServerReferenceId(actionId)
}
