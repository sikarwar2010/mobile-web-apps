/** Display label when legal ownership cannot be resolved. */
export const OWNER_NAME_NOT_RECORDED = "Not recorded"

export type OwnerNameSource = {
  name?: string | null
  ownerIndex?: number | null
}

const OWNER_RELATIONSHIPS = new Set(["self", "owner"])

/** True only when the respondent is explicitly recorded as the legal owner. */
export function isRespondentOwnerRelationship(relationshipWithOwner?: string | null): boolean {
  const normalized = relationshipWithOwner?.trim().toLowerCase()
  return Boolean(normalized && OWNER_RELATIONSHIPS.has(normalized))
}

function orderedOwnerNames(coOwners: ReadonlyArray<OwnerNameSource> | null | undefined): string[] {
  if (!coOwners?.length) return []
  return [...coOwners]
    .sort((a, b) => (a.ownerIndex ?? Number.MAX_SAFE_INTEGER) - (b.ownerIndex ?? Number.MAX_SAFE_INTEGER))
    .map((owner) => owner.name?.trim() ?? "")
    .filter((name) => name.length > 0)
}

/**
 * Resolve the legal property owner display name.
 *
 * Rules:
 * 1. Prefer co-owner records ordered by ownerIndex.
 * 2. Fall back to respondent name only when relationship confirms the respondent is the owner.
 * 3. Never substitute surveyor, tenant, caretaker, or an unrelated respondent.
 */
export function resolvePrimaryOwnerName(input: {
  coOwners?: ReadonlyArray<OwnerNameSource> | null
  respondentName?: string | null
  relationshipWithOwner?: string | null
}): string | null {
  const primary = orderedOwnerNames(input.coOwners)[0]
  if (primary) return primary
  if (isRespondentOwnerRelationship(input.relationshipWithOwner)) {
    return input.respondentName?.trim() || null
  }
  return null
}

export function formatPrimaryOwnerName(input: {
  coOwners?: ReadonlyArray<OwnerNameSource> | null
  respondentName?: string | null
  relationshipWithOwner?: string | null
}): string {
  return resolvePrimaryOwnerName(input) ?? OWNER_NAME_NOT_RECORDED
}
