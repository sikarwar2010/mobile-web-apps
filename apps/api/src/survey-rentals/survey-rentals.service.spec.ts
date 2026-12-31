import { BadRequestException, ForbiddenException } from "@nestjs/common"
import { jest } from "@jest/globals"
import { SurveyRentalsService } from "./survey-rentals.service.js"
import type { AuthenticatedUser } from "../common/interfaces/authenticated-user.interface.js"

describe("SurveyRentalsService", () => {
  const user = {
    id: "user-1",
    permissions: ["survey:view"],
    tenantRoles: [],
  } as unknown as AuthenticatedUser
  const repository = {
    findBySurvey: jest.fn(),
    findById: jest.fn(),
    assertFloorBelongsToSurvey: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  }
  const surveysService = {
    assertReadableSurvey: jest.fn(),
    assertEditableSurvey: jest.fn(),
  }
  const service = new SurveyRentalsService(repository as never, surveysService as never)

  beforeEach(() => {
    jest.clearAllMocks()
  })

  it("rejects tenant writes when occupancy is not rented", async () => {
    surveysService.assertEditableSurvey.mockResolvedValue({ id: "s1", occupancyStatus: "OWNER_OCCUPIED" })
    await expect(service.create({ surveyId: "s1", tenantName: "Ravi" }, user)).rejects.toBeInstanceOf(
      BadRequestException
    )
    expect(repository.create).not.toHaveBeenCalled()
  })

  it("creates a tenant when the survey is fully rented", async () => {
    surveysService.assertEditableSurvey.mockResolvedValue({ id: "s1", occupancyStatus: "FULLY_RENTED" })
    repository.create.mockResolvedValue({ id: "r1", tenantName: "Ravi" })
    await expect(service.create({ surveyId: "s1", tenantName: "Ravi" }, user)).resolves.toEqual({
      id: "r1",
      tenantName: "Ravi",
    })
  })

  it("allows tenant details without monthly rent", async () => {
    surveysService.assertEditableSurvey.mockResolvedValue({ id: "s1", occupancyStatus: "PARTIALLY_RENTED" })
    repository.create.mockResolvedValue({ id: "r2", tenantName: "Sita", monthlyRent: null })
    await expect(service.create({ surveyId: "s1", tenantName: "Sita" }, user)).resolves.toEqual({
      id: "r2",
      tenantName: "Sita",
      monthlyRent: null,
    })
    expect(repository.create).toHaveBeenCalledWith({ surveyId: "s1", tenantName: "Sita" }, "user-1")
  })

  it("rejects unauthorized survey access before writing", async () => {
    surveysService.assertEditableSurvey.mockRejectedValue(new ForbiddenException("not allowed"))
    await expect(service.create({ surveyId: "s1", tenantName: "Ravi" }, user)).rejects.toBeInstanceOf(
      ForbiddenException
    )
  })

  it("hides tenant mobile numbers from viewers without update or approve", async () => {
    surveysService.assertReadableSurvey.mockResolvedValue({
      id: "s1",
      stateId: "st",
      districtId: "d",
      ulbId: "u",
      wardId: "w",
    })
    repository.findBySurvey.mockResolvedValue([{ id: "r1", tenantName: "Ravi", tenantMobile: "9876543210" }])
    await expect(service.findBySurvey("s1", user)).resolves.toEqual([
      { id: "r1", tenantName: "Ravi", tenantMobile: null },
    ])
  })
})
