import { describe, expect, it, jest } from "@jest/globals"
import { SurveysRepository } from "./surveys.repository.js"

describe("SurveysRepository.updateWithConcurrency", () => {
  it("skips no-op patches without opening a write transaction", async () => {
    const survey = { id: "s1", ownerName: "Asha", deletedAt: null }
    const findFirst = jest.fn().mockResolvedValue(survey as never)
    const transaction = jest.fn()
    const repo = new SurveysRepository({
      db: {
        survey: { findFirst },
        $transaction: transaction,
      },
    } as never)

    await expect(
      repo.updateWithConcurrency({
        id: "s1",
        data: { ownerName: " Asha " },
        expectedVersion: 3,
        changedBy: "u1",
        fromStatus: "IN_PROGRESS",
        previous: { ownerName: "Asha" },
        operationId: "op-1",
        source: "MOBILE",
      })
    ).resolves.toEqual(survey)
    expect(transaction).not.toHaveBeenCalled()
    expect(findFirst).toHaveBeenCalled()
  })

  it("persists a real patch without inserting a business UPDATED audit row", async () => {
    const updated = { id: "s1", ownerName: "B", deletedAt: null, serverVersion: 4 }
    const tx = {
      survey: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 } as never),
        findFirstOrThrow: jest.fn().mockResolvedValue(updated as never),
      },
      surveyEditSession: {
        findUnique: jest.fn().mockResolvedValue(null as never),
        findMany: jest.fn().mockResolvedValue([] as never),
        create: jest.fn().mockResolvedValue({} as never),
        update: jest.fn().mockResolvedValue({} as never),
      },
      $executeRawUnsafe: jest.fn().mockResolvedValue(1 as never),
    }
    const prisma = {
      db: {
        $transaction: jest.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
      },
    }
    const repo = new SurveysRepository(prisma as never)

    await expect(
      repo.updateWithConcurrency({
        id: "s1",
        data: { ownerName: "B" },
        expectedVersion: 3,
        changedBy: "u1",
        fromStatus: "IN_PROGRESS",
        previous: { ownerName: "A" },
        operationId: "op-1",
        source: "MOBILE",
      })
    ).resolves.toEqual(updated)

    expect(tx.surveyEditSession.create).toHaveBeenCalled()
    expect(tx.$executeRawUnsafe).not.toHaveBeenCalled()
  })
})
