import {
  formatPrimaryOwnerName,
  OWNER_NAME_NOT_RECORDED,
  resolvePrimaryOwnerName as resolveSharedPrimaryOwnerName,
  type OwnerNameSource,
} from "@workspace/validation"

export { OWNER_NAME_NOT_RECORDED }

/**
 * Resolve the display name for the property's primary owner.
 * Callers must load coOwners ordered by `ownerIndex` asc when possible.
 */
export function resolvePrimaryOwnerName(
  coOwners: ReadonlyArray<OwnerNameSource> | null | undefined,
  respondentName?: string | null,
  relationshipWithOwner?: string | null
): string | null {
  return resolveSharedPrimaryOwnerName({ coOwners, respondentName, relationshipWithOwner })
}

export function displayPrimaryOwnerName(
  coOwners: ReadonlyArray<OwnerNameSource> | null | undefined,
  respondentName?: string | null,
  relationshipWithOwner?: string | null
): string {
  return formatPrimaryOwnerName({ coOwners, respondentName, relationshipWithOwner })
}
