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

/** Trigram indexes need three characters, and a longer id list costs more than it saves. */
const MIN_INDEXED_SEARCH_LENGTH = 3
const MAX_OWNER_MATCHES = 500

type CoOwnerReader = {
  coOwner: {
    findMany(args: {
      where: Prisma.CoOwnerWhereInput
      select: { surveyId: true }
      take: number
    }): PromiseLike<Array<{ surveyId: string }>>
  }
}

/**
 * Looks the co-owner names up first and searches surveys by the ids found. Inside an `OR`, the relation filter makes
 * PostgreSQL check every survey; ids let it combine the indexes of all searched columns. The result is the same.
 * The ids only ever narrow a query that also carries the caller's tenant filter.
 */
export async function indexedOwnerClauses(
  db: CoOwnerReader,
  clauses: Prisma.SurveyWhereInput[],
  search: string
): Promise<Prisma.SurveyWhereInput[]> {
  if (search.length < MIN_INDEXED_SEARCH_LENGTH || !clauses.some(clause => clause.coOwners)) return clauses
  const matches = await db.coOwner.findMany({
    where: { name: { contains: search, mode: "insensitive" } },
    select: { surveyId: true },
    take: MAX_OWNER_MATCHES + 1,
  })
  if (matches.length > MAX_OWNER_MATCHES) return clauses
  const ids = [...new Set(matches.map(match => match.surveyId))]
  return clauses.map(clause => (clause.coOwners ? { id: { in: ids } } : clause))
}
