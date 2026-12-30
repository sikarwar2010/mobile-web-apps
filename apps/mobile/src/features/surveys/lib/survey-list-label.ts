import { formatPrimaryOwnerName } from "@workspace/validation"

const TEMPORARY_PROPERTY_ID_PREFIX = "TEMP-MOBILE-"

export type SurveyListLabelInput = {
  propertyId: string
  houseDoorNo: string | null
  respondentName: string | null
  relationshipWithOwner?: string | null
  wardNumber: string | null
  coOwners?: readonly { name: string | null; ownerIndex?: number | null }[]
}

export type SurveyListLabel = {
  title: string
  subtitle: string
}

/**
 * Card title for survey lists. Temporary mobile ids stay hidden until the real property id exists.
 * Subtitle uses the legal owner, never a tenant/surveyor stand-in.
 */
export function surveyListLabel(
  input: SurveyListLabelInput,
  t: (english: string) => string = (english) => english
): SurveyListLabel {
  const ward = `${t("Ward")} ${input.wardNumber || "—"}`
  const house = input.houseDoorNo?.trim() ?? ""
  const owner = formatPrimaryOwnerName({
    coOwners: input.coOwners,
    respondentName: input.respondentName,
    relationshipWithOwner: input.relationshipWithOwner,
  })
  const propertyId = input.propertyId.trim()
  if (propertyId.length > 0 && !propertyId.startsWith(TEMPORARY_PROPERTY_ID_PREFIX)) {
    return {
      title: propertyId,
      subtitle: [house, owner, ward].filter((part) => part.length > 0).join(" · "),
    }
  }
  const title = house || owner || t("Property ID pending")
  const subtitleName = title === owner ? "" : owner
  return {
    title,
    subtitle: [subtitleName, ward].filter((part) => part.length > 0).join(" · "),
  }
}
