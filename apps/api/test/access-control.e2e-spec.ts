import { afterAll, beforeAll, describe, expect, it } from "@jest/globals"
import { ValidationPipe, type INestApplication } from "@nestjs/common"
import { Test } from "@nestjs/testing"
import { randomUUID } from "node:crypto"
import type { Server } from "node:http"
import request from "supertest"
import type { PrismaService as PrismaServiceType } from "../src/prisma/prisma.service.js"
import { STORAGE_SERVICE } from "../src/storage/storage.types.js"

/**
 * HTTP-level access control against a disposable Postgres and Redis (see DATABASE_URL / REDIS_URL).
 * Identities use the non-production dev-auth path; every guard, service and query is the real one.
 */
process.env.NODE_ENV = "test"
process.env.ALLOW_DEV_AUTH = "true"

const run = randomUUID().slice(0, 8)
const id = (name: string) => `${name}-${run}`
const GEO = {
  A: { stateId: id("state"), districtId: id("district"), ulbId: id("ulb-a"), wardId: id("ward-a") },
  B: { stateId: id("state"), districtId: id("district"), ulbId: id("ulb-b"), wardId: id("ward-b") },
}

type Body<T = unknown> = { success: boolean; message: string; data: T }

describe("Access control (e2e)", () => {
  let app: INestApplication
  let db: PrismaServiceType["db"]
  const surveyIds = { A: randomUUID(), B: randomUUID() }

  const http = () => request(app.getHttpServer() as Server)
  const as = (user: string) => `Bearer dev:${id(user)}`

  async function createUser(name: string, roleName?: string, geo?: Partial<(typeof GEO)["A"]>) {
    const user = await db.user.create({
      data: { clerkUserId: id(name), email: `${id(name)}@example.test`, fullName: name },
    })
    if (roleName) {
      const role = await db.role.findUniqueOrThrow({ where: { name: roleName } })
      await db.userTenantRole.create({
        data: { userId: user.id, roleId: role.id, assignedBy: user.id, ...geo },
      })
    }
    return user
  }

  beforeAll(async () => {
    const [{ AppModule }, { PrismaService }] = await Promise.all([
      import("../src/app.module.js"),
      import("../src/prisma/prisma.service.js"),
    ])
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(STORAGE_SERVICE)
      .useValue({
        isConfigured: () => true,
        uploadObject: (input: { key: string; body: Buffer; mimeType: string }) =>
          Promise.resolve({
            key: input.key,
            url: `https://storage.example.test/${input.key}`,
            bucket: "test",
            provider: "MINIO",
            sizeBytes: input.body.byteLength,
            mimeType: input.mimeType,
          }),
        deleteObject: () => Promise.resolve(),
      })
      .compile()
    app = moduleRef.createNestApplication()
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
        transformOptions: { enableImplicitConversion: true },
      })
    )
    await app.init()
    db = app.get(PrismaService).db

    await db.state.create({ data: { id: GEO.A.stateId, name: id("State"), code: run.slice(0, 6) } })
    await db.district.create({
      data: { id: GEO.A.districtId, name: id("District"), code: "TST", stateId: GEO.A.stateId },
    })
    for (const key of ["A", "B"] as const) {
      const geo = GEO[key]
      await db.ulb.create({
        data: {
          id: geo.ulbId,
          name: geo.ulbId,
          code: geo.ulbId,
          type: "MUNICIPAL_COUNCIL",
          districtId: geo.districtId,
        },
      })
      await db.ward.create({ data: { id: geo.wardId, wardNumber: "1", wardName: geo.wardId, ulbId: geo.ulbId } })
    }

    // Sign the ADMIN in first so no later caller is "the first signed-in user".
    await createUser("admin", "ADMIN")
    await http().get("/users/me").set("authorization", as("admin")).expect(200)

    // Same shape the web app stores for "All Wards" allotments: parents plus ulbId, no wardId.
    const allWards = (geo: (typeof GEO)["A"]) => ({ ...geo, wardId: null as unknown as string })
    await createUser("qc-a", "QC_SUPERVISOR", allWards(GEO.A))
    await createUser("surveyor-a", "SURVEYOR", allWards(GEO.A))
    await createUser("surveyor-b", "SURVEYOR", allWards(GEO.B))
    await createUser("dept-admin-a", "DEPT_ADMIN", allWards(GEO.A))
    await createUser("pending", "PENDING_APPROVAL")
    await createUser("state-admin", "ADMIN", { stateId: GEO.A.stateId })
    await createUser("district-qc", "QC_SUPERVISOR", { stateId: GEO.A.stateId, districtId: GEO.A.districtId })

    for (const key of ["A", "B"] as const) {
      const owner = await db.user.findUniqueOrThrow({ where: { clerkUserId: id(`surveyor-${key.toLowerCase()}`) } })
      await db.survey.create({
        data: {
          id: surveyIds[key],
          ...GEO[key],
          propertyId: id(`PROP-${key}`),
          assessmentYear: "AY_2025_2026",
          surveyStatus: "SUBMITTED",
          createdById: owner.id,
          assignedToId: owner.id,
        },
      })
    }
  }, 60_000)

  afterAll(async () => {
    await app?.close()
  })

  describe("authentication", () => {
    it.each([
      ["no Authorization header", undefined],
      ["a non-Bearer scheme", "Basic abc"],
      ["a malformed token", "Bearer not-a-jwt"],
    ])("rejects %s with 401", async (_label, header) => {
      const req = http().get("/surveys")
      if (header) void req.set("authorization", header)
      await req.expect(401)
    })

    it("gives a pending user no data access", async () => {
      await http().get("/users/me").set("authorization", as("pending")).expect(200)
      await http().get("/surveys").set("authorization", as("pending")).expect(403)
      await http().get(`/surveys/${surveyIds.A}`).set("authorization", as("pending")).expect(403)
    })
  })

  describe("tenant isolation between ULBs of the same district", () => {
    it("lists and opens surveys of the caller's own ULB", async () => {
      const list = await http().get("/surveys?limit=100").set("authorization", as("qc-a")).expect(200)
      const ids = (list.body as Body<{ items: Array<{ id: string }> }>).data.items.map(item => item.id)
      expect(ids).toEqual([surveyIds.A])
      await http().get(`/surveys/${surveyIds.A}/record`).set("authorization", as("qc-a")).expect(200)
    })

    it.each(["", "/record", "/history", "/audit-history"])(
      "refuses GET /surveys/:id%s of a sibling ULB",
      async path => {
        await http().get(`/surveys/${surveyIds.B}${path}`).set("authorization", as("qc-a")).expect(403)
      }
    )

    it("refuses to return or correct a survey of a sibling ULB", async () => {
      await http()
        .post(`/surveys/${surveyIds.B}/reject`)
        .set("authorization", as("qc-a"))
        .send({ qcRemarks: "not my ULB" })
        .expect(403)
      await http()
        .post(`/qc/survey/${surveyIds.B}/action`)
        .set("authorization", as("qc-a"))
        .send({ action: "reject", qcRemarks: "not my ULB" })
        .expect(403)
      const survey = await db.survey.findUniqueOrThrow({ where: { id: surveyIds.B } })
      expect(survey.surveyStatus).toBe("SUBMITTED")
    })

    it("refuses to create a survey in a sibling ULB", async () => {
      await http()
        .post("/surveys")
        .set("authorization", as("surveyor-a"))
        .send({ ...GEO.B, propertyId: id("NEW"), assessmentYear: "AY_2025_2026" })
        .expect(403)
    })

    it("refuses to open or edit a user of a sibling ULB", async () => {
      const target = await db.user.findUniqueOrThrow({ where: { clerkUserId: id("surveyor-b") } })
      await http().get(`/users/${target.id}`).set("authorization", as("dept-admin-a")).expect(403)
      await http()
        .patch(`/users/${target.id}`)
        .set("authorization", as("dept-admin-a"))
        .send({ isActive: false })
        .expect(403)
      expect((await db.user.findUniqueOrThrow({ where: { id: target.id } })).isActive).toBe(true)
    })
  })

  it("counts only users inside the caller's scope in the directory summary", async () => {
    const res = await http().get("/users/stats").set("authorization", as("dept-admin-a")).expect(200)
    const stats = (res.body as Body<{ total: number; surveyors: number; admins: number; pending: number }>).data
    expect(stats).toMatchObject({ total: 3, surveyors: 1, qcSupervisors: 1, admins: 0, pending: 0 })
  })

  describe("filters below a wider assignment", () => {
    it.each([
      ["state-admin", "districtId", () => GEO.A.districtId],
      ["state-admin", "ulbId", () => GEO.B.ulbId],
      ["state-admin", "wardId", () => GEO.B.wardId],
      ["district-qc", "ulbId", () => GEO.B.ulbId],
      ["district-qc", "wardId", () => GEO.A.wardId],
    ])("lets %s filter by %s alone", async (caller, param, value) => {
      await http().get(`/qc/metrics?${param}=${value()}`).set("authorization", as(caller)).expect(200)
    })

    it("still refuses a sibling ULB, its ward and unknown geography", async () => {
      for (const query of [`ulbId=${GEO.B.ulbId}`, `wardId=${GEO.B.wardId}`, "ulbId=missing", "wardId=missing"]) {
        await http().get(`/qc/metrics?${query}`).set("authorization", as("qc-a")).expect(403)
      }
      // The most specific value decides, so an allowed ULB cannot vouch for another ULB's ward.
      await http()
        .get(`/qc/metrics?districtId=${GEO.A.districtId}&wardId=${GEO.B.wardId}`)
        .set("authorization", as("qc-a"))
        .expect(403)
    })
  })

  describe("platform-wide role and permission catalog", () => {
    it("refuses a ULB-scoped role manager and allows a global ADMIN", async () => {
      const role = await db.role.findUniqueOrThrow({ where: { name: "DEPT_ADMIN" }, include: { permissions: true } })
      const everything = (await db.permission.findMany({ select: { id: true } })).map(permission => permission.id)

      await http()
        .put(`/roles/${role.id}/permissions`)
        .set("authorization", as("dept-admin-a"))
        .send({ permissionIds: everything })
        .expect(403)
      expect(await db.rolePermission.count({ where: { roleId: role.id } })).toBe(role.permissions.length)

      await http()
        .post("/roles")
        .set("authorization", as("dept-admin-a"))
        .send({ name: id("ESCALATE") })
        .expect(403)
      await http().post("/permissions").set("authorization", as("dept-admin-a")).send({ name: "x:y" }).expect(403)

      await http()
        .put(`/roles/${role.id}/permissions`)
        .set("authorization", as("admin"))
        .send({ permissionIds: role.permissions.map(permission => permission.permissionId) })
        .expect(200)
    })
  })

  describe("user import", () => {
    const importCsv = (user: string, rows: string[]) =>
      http()
        .post("/users/import")
        .set("authorization", as(user))
        .attach("file", Buffer.from(["id,email,first_name,last_name,phone_number,role", ...rows].join("\n")), "u.csv")

    it("does not let a ULB manager rewrite an account outside the ULB", async () => {
      const victim = await db.user.findUniqueOrThrow({ where: { clerkUserId: id("admin") } })
      await importCsv("dept-admin-a", [`${victim.clerkUserId},${id("attacker")}@example.test,Mal,Lory,,`]).expect(201)
      const after = await db.user.findUniqueOrThrow({ where: { id: victim.id } })
      expect(after.email).toBe(victim.email)
      expect(after.fullName).toBe(victim.fullName)
    })

    it("never turns an imported field role into a platform-wide assignment", async () => {
      const email = `${id("imported")}@example.test`
      await importCsv("admin", [`,${email},New,Surveyor,,SURVEYOR`]).expect(201)
      const user = await db.user.findUniqueOrThrow({
        where: { email },
        include: { tenantRoles: { where: { isActive: true }, include: { role: true } } },
      })
      expect(user.tenantRoles.map(assignment => assignment.role.name)).toEqual(["PENDING_APPROVAL"])
      expect(user.requestedRole).toBe("SURVEYOR")
    })
  })

  describe("photo metadata", () => {
    it("rejects an object key that does not belong to the survey", async () => {
      const draft = await db.survey.create({
        data: {
          ...GEO.A,
          propertyId: id("PHOTO"),
          assessmentYear: "AY_2025_2026",
          createdById: (await db.user.findUniqueOrThrow({ where: { clerkUserId: id("surveyor-a") } })).id,
        },
      })
      const base = { surveyId: draft.id, photoType: "FRONT", url: "https://cdn.example.test/a.jpg" }
      for (const objectKey of [
        "exports/other-user/job/report.xlsx",
        `uploads/s/d/u/w/survey/${surveyIds.B}/photo.jpg`,
        `uploads/s/d/u/w/survey/${draft.id}/../../secret.jpg`,
      ]) {
        await http()
          .post("/photos")
          .set("authorization", as("surveyor-a"))
          .send({ ...base, objectKey })
          .expect(400)
      }
      expect(await db.photo.count({ where: { surveyId: draft.id } })).toBe(0)
    })

    it("accepts a mobile retake, whose multipart width and height arrive as text", async () => {
      const owner = await db.user.findUniqueOrThrow({ where: { clerkUserId: id("surveyor-a") } })
      const draft = await db.survey.create({
        data: { ...GEO.A, propertyId: id("RETAKE"), assessmentYear: "AY_2025_2026", createdById: owner.id },
      })
      const photo = await db.photo.create({
        data: { surveyId: draft.id, photoType: "FRONT", url: "https://cdn.example.test/old.jpg" },
      })
      const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
      const retake = (width: string) =>
        http()
          .put(`/photos/${photo.id}/replace`)
          .set("authorization", as("surveyor-a"))
          .field("photoType", "FRONT")
          .field("capturedAt", new Date().toISOString())
          .field("width", width)
          .field("height", "900")
          .attach("file", jpeg, { filename: "retake.jpg", contentType: "image/jpeg" })
      await retake("1200").expect(200)
      expect(await db.photo.findUniqueOrThrow({ where: { id: photo.id } })).toMatchObject({ width: 1200, height: 900 })
      await retake("wide").expect(400)
    })
  })
})
