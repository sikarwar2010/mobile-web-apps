import type { Prisma } from "@workspace/database"

/** Owner-name search matches legal owners, plus respondent only when they are recorded as the owner. */
export function ownerSearchClauses(search: string): Prisma.SurveyWhereInput[] {
  const contains = { contains: search, mode: "insensitive" as const }
  return [
    { coOwners: { some: { name: contains } } },
    {
      AND: [
        { respondentName: contains },
        {
          OR: [
            { relationshipWithOwner: { equals: "Self", mode: "insensitive" } },
            { relationshipWithOwner: { equals: "Owner", mode: "insensitive" } },
          ],
        },
      ],
    },
  ]
}
