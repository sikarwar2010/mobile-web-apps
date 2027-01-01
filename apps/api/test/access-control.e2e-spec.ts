import { afterAll, beforeAll, describe, expect, it } from "@jest/globals"
import { ValidationPipe, type INestApplication } from "@nestjs/common"
import { Test } from "@nestjs/testing"
import { signPhotoAccessToken } from "@workspace/excel-reports"
import { randomUUID } from "node:crypto"
import type { Server } from "node:http"
import { Readable } from "node:stream"
import request from "supertest"
import { SharedCacheService } from "../src/cache/shared-cache.service.js"
import type { PrismaService as PrismaServiceType } from "../src/prisma/prisma.service.js"
import { STORAGE_SERVICE } from "../src/storage/storage.types.js"

/**
 * HTTP-level access control against a disposable Postgres and Redis (see DATABASE_URL / REDIS_URL).
 * Identities use the non-production dev-auth path; every guard, service and query is the real one.
 */
process.env.NODE_ENV = "test"
process.env.ALLOW_DEV_AUTH = "true"
process.env.METRICS_BEARER_TOKEN = process.env.METRICS_BEARER_TOKEN || "ci-metrics-token"
process.env.PHOTO_ACCESS_TOKEN_SECRET = process.env.PHOTO_ACCESS_TOKEN_SECRET || "ci-photo-access-secret"

const run = randomUUID().slice(0, 8)
const id = (name: string) => `${name}-${run}`
const GEO = {
  A: { stateId: id("state"), districtId: id("district"), ulbId: id("ulb-a"), wardId: id("ward-a") },
  B: { stateId: id("state"), districtId: id("district"), ulbId: id("ulb-b"), wardId: id("ward-b") },
  C: { stateId: id("state-c"), districtId: id("district-c"), ulbId: id("ulb-c"), wardId: id("ward-c") },
  D: { stateId: id("state"), districtId: id("district-d"), ulbId: id("ulb-d"), wardId: id("ward-d") },
}

type Body<T = unknown> = { success: boolean; message: string; data: T }

describe("Access control (e2e)", () => {
  let app: INestApplication
  let db: PrismaServiceType["db"]
  const surveyIds = { A: randomUUID(), B: randomUUID(), C: randomUUID(), D: randomUUID(), W: randomUUID() }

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
        getObjectStream: () =>
          Promise.resolve({
            body: Readable.from(Buffer.from("jpeg")),
            contentType: "image/jpeg",
            contentLength: 4,
          }),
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
    // "x" is no hex digit, so this code can never equal the first one.
    await db.state.create({ data: { id: GEO.C.stateId, name: id("StateC"), code: `x${run.slice(0, 5)}` } })
    await db.district.create({
      data: { id: GEO.C.districtId, name: id("DistrictC"), code: "TSC", stateId: GEO.C.stateId },
    })
    await db.district.create({
      data: { id: GEO.D.districtId, name: id("DistrictD"), code: "TSD", stateId: GEO.A.stateId },
    })
    for (const key of ["A", "B", "C", "D"] as const) {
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
    await db.ward.create({ data: { id: id("ward-a2"), wardNumber: "2", wardName: id("ward-a2"), ulbId: GEO.A.ulbId } })

    // Sign the ADMIN in first so no later caller is "the first signed-in user".
    await createUser("admin", "ADMIN")
    await http().get("/users/me").set("authorization", as("admin")).expect(200)

    // Same shape the web app stores for "All Wards" allotments: parents plus ulbId, no wardId.
    const allWards = (geo: (typeof GEO)["A"]) => ({ ...geo, wardId: null as unknown as string })
    await createUser("qc-a", "QC_SUPERVISOR", allWards(GEO.A))
    await createUser("surveyor-a", "SURVEYOR", allWards(GEO.A))
    await createUser("surveyor-a2", "SURVEYOR", allWards(GEO.A))
    await createUser("supervisor-a", "FIELD_SUPERVISOR", allWards(GEO.A))
    await createUser("surveyor-b", "SURVEYOR", allWards(GEO.B))
    await createUser("surveyor-c", "SURVEYOR", allWards(GEO.C))
    await createUser("surveyor-d", "SURVEYOR", allWards(GEO.D))
    await createUser("surveyor-ward-a", "SURVEYOR", GEO.A)
    await createUser("disabled-a", "SURVEYOR", allWards(GEO.A))
    await createUser("dept-admin-a", "DEPT_ADMIN", allWards(GEO.A))
    await createUser("pending", "PENDING_APPROVAL")
    await createUser("geoless-surveyor", "SURVEYOR")
    await createUser("geoless-supervisor", "FIELD_SUPERVISOR")
    await createUser("geoless-qc", "QC_SUPERVISOR")
    await createUser("state-admin", "ADMIN", { stateId: GEO.A.stateId })
    await createUser("district-qc", "QC_SUPERVISOR", { stateId: GEO.A.stateId, districtId: GEO.A.districtId })

    for (const key of ["A", "B", "C", "D"] as const) {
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
    const wardOwner = await db.user.findUniqueOrThrow({ where: { clerkUserId: id("surveyor-a") } })
    await db.survey.create({
      data: {
        id: surveyIds.W,
        ...GEO.A,
        wardId: id("ward-a2"),
        propertyId: id("PROP-W"),
        assessmentYear: "AY_2025_2026",
        surveyStatus: "SUBMITTED",
        createdById: wardOwner.id,
        assignedToId: wardOwner.id,
      },
    })
  }, 60_000)

  afterAll(async () => {
    await app?.close()
  })

  describe("rate limits and form catalogs", () => {
    it("limits one user without touching another behind the same address, and says when to return", async () => {
      const call = (user: string) => http().get("/configuration/form-catalogs").set("authorization", as(user))
      const statuses: number[] = []
      let retryAfter = ""
      for (let i = 0; i < 125; i += 1) {
        const response = await call("surveyor-d")
        statuses.push(response.status)
        if (response.status === 429) retryAfter = response.get("Retry-After") ?? ""
      }
      expect(statuses.filter(status => status === 200)).toHaveLength(120)
      expect(statuses.slice(120)).toEqual([429, 429, 429, 429, 429])
      const wait = Number(retryAfter)
      expect(wait).toBeGreaterThan(0)
      expect(wait).toBeLessThanOrEqual(60)
      await call("surveyor-c").expect(200)
      // Another route has its own allowance, so a busy form never blocks the profile.
      await http().get("/users/me").set("authorization", as("surveyor-d")).expect(200)
    }, 60_000)

    it("returns every form catalog in one answer with active entries only", async () => {
      const category = await db.referenceCategory.upsert({
        where: { code: "ROAD_TYPE" },
        update: {},
        create: { code: "ROAD_TYPE", name: "Road type" },
      })
      await db.referenceEntry.createMany({
        data: [
          { categoryId: category.id, code: id("ON"), name: "On", status: "ACTIVE" },
          { categoryId: category.id, code: id("OFF"), name: "Off", status: "DISABLED" },
        ],
      })
      // These rows were written behind the API's back. Its own catalog changes clear the cache themselves.
      await app.get(SharedCacheService).invalidate("formCatalogs", "all")
      const response = await http()
        .get("/configuration/form-catalogs")
        .set("authorization", as("surveyor-a"))
        .expect(200)
      const body = response.body as Record<string, { code: string; name: string }[]> & {
        data?: Record<string, { code: string; name: string }[]>
      }
      const catalogs = body.data ?? body
      expect(Object.keys(catalogs)).toHaveLength(9)
      const codes = catalogs["ROAD_TYPE"]?.map(entry => entry.code)
      expect(codes).toContain(id("ON"))
      expect(codes).not.toContain(id("OFF"))
    })

    it("refuses accounts without survey access", async () => {
      await http().get("/configuration/form-catalogs").expect(401)
      await http().get("/configuration/form-catalogs").set("authorization", as("pending")).expect(403)
    })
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

    it("rejects a disabled account even when the local session still exists", async () => {
      await http().get("/users/me").set("authorization", as("disabled-a")).expect(200)
      const disabled = await db.user.findUniqueOrThrow({ where: { clerkUserId: id("disabled-a") } })
      await db.user.update({ where: { id: disabled.id }, data: { isActive: false } })
      await http().get("/surveys").set("authorization", as("disabled-a")).expect(401)
      await http().get("/users/me").set("authorization", as("disabled-a")).expect(401)
      await db.user.update({ where: { id: disabled.id }, data: { isActive: true } })
    })
  })

  describe("geo-less field roles fail closed", () => {
    it.each(["geoless-surveyor", "geoless-supervisor", "geoless-qc"])(
      "denies %s every survey in every ULB",
      async user => {
        const list = await http().get("/surveys?limit=100").set("authorization", as(user)).expect(200)
        expect((list.body as Body<{ items: unknown[] }>).data.items).toEqual([])
        await http().get(`/surveys/${surveyIds.A}`).set("authorization", as(user)).expect(403)
        await http().get(`/surveys/${surveyIds.B}`).set("authorization", as(user)).expect(403)
      }
    )

    it("lets a global ADMIN list the read-only field-staff audit", async () => {
      const res = await http().get("/users/field-access-audit").set("authorization", as("admin")).expect(200)
      const items = (res.body as Body<Array<{ roleName: string; email: string }>>).data
      expect(items.some(item => item.roleName === "SURVEYOR")).toBe(true)
      await http().get("/users/field-access-audit").set("authorization", as("qc-a")).expect(403)
    })
  })

  describe("closed public storage and metrics", () => {
    it("returns 404 for unauthenticated object-key streaming", async () => {
      await http().get("/api/storage/uploads/state/district/ulb/ward/survey/s1/front.jpg").expect(404)
    })

    it("rejects a public metrics scrape and accepts the monitoring bearer token", async () => {
      await http().get("/metrics").expect(401)
      await http().get("/metrics").set("authorization", "Bearer ci-metrics-token").expect(200)
    })

    it("keeps live and health public", async () => {
      await http().get("/live").expect(200)
      await http().get("/health").expect(200)
    })
  })

  describe("tenant isolation between ULBs of the same district", () => {
    it("lists and opens surveys of the caller's own ULB", async () => {
      const list = await http().get("/surveys?limit=100").set("authorization", as("qc-a")).expect(200)
      const ids = (list.body as Body<{ items: Array<{ id: string }> }>).data.items.map(item => item.id)
      expect(ids.sort()).toEqual([surveyIds.A, surveyIds.W].sort())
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

    it("refuses surveys in another state, district, and ward", async () => {
      await http().get(`/surveys/${surveyIds.C}`).set("authorization", as("surveyor-a")).expect(403)
      await http().get(`/surveys/${surveyIds.D}`).set("authorization", as("qc-a")).expect(403)
      await http().get(`/surveys/${surveyIds.W}`).set("authorization", as("surveyor-ward-a")).expect(403)
      await http().get(`/surveys/${surveyIds.A}`).set("authorization", as("surveyor-ward-a")).expect(200)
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
    expect(stats).toMatchObject({ total: 7, surveyors: 4, qcSupervisors: 1, supervisors: 1, admins: 0, pending: 0 })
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

    it("refuses another surveyor editing a draft photo", async () => {
      const owner = await db.user.findUniqueOrThrow({ where: { clerkUserId: id("surveyor-a") } })
      const draft = await db.survey.create({
        data: {
          ...GEO.A,
          propertyId: id("OWN"),
          assessmentYear: "AY_2025_2026",
          createdById: owner.id,
          assignedToId: owner.id,
        },
      })
      const photo = await db.photo.create({
        data: { surveyId: draft.id, photoType: "SIDE", url: "https://cdn.example.test/side.jpg" },
      })
      await http()
        .patch(`/photos/${photo.id}`)
        .set("authorization", as("qc-a"))
        .send({ photoType: "FRONT" })
        .expect(403)
      await http()
        .patch(`/surveys/${draft.id}`)
        .set("authorization", as("surveyor-a2"))
        .send({ respondentName: "Nope" })
        .expect(403)
      await http()
        .patch(`/surveys/${draft.id}`)
        .set("authorization", as("supervisor-a"))
        .send({ respondentName: "Nope" })
        .expect(403)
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

  describe("HMAC photo access", () => {
    it("streams a photo for a valid token, audits the download, and rejects forged or expired tokens", async () => {
      const owner = await db.user.findUniqueOrThrow({ where: { clerkUserId: id("surveyor-a") } })
      const draft = await db.survey.create({
        data: {
          ...GEO.A,
          propertyId: id("HMAC"),
          assessmentYear: "AY_2025_2026",
          createdById: owner.id,
          assignedToId: owner.id,
        },
      })
      const photo = await db.photo.create({
        data: {
          surveyId: draft.id,
          photoType: "FRONT",
          url: "uploads/state/district/ulb/ward/survey/hmac/front.jpg",
          objectKey: "uploads/state/district/ulb/ward/survey/hmac/front.jpg",
        },
      })
      const secret = process.env.PHOTO_ACCESS_TOKEN_SECRET ?? "ci-photo-access-secret"
      const token = signPhotoAccessToken({ photoId: photo.id, exp: Date.now() + 60_000 }, secret)
      const ok = await http()
        .get(`/photos/access/${photo.id}?token=${encodeURIComponent(token)}`)
        .expect(200)
      expect(ok.headers["content-type"]).toMatch(/image\/jpeg/)
      const audits = await db.configAuditLog.findMany({
        where: { entityType: "Photo", entityId: photo.id, action: "DOWNLOAD" },
      })
      expect(audits.length).toBeGreaterThan(0)

      await http().get(`/photos/access/${photo.id}?token=forged.token`).expect(401)
      const expired = signPhotoAccessToken({ photoId: photo.id, exp: Date.now() - 1 }, secret)
      await http()
        .get(`/photos/access/${photo.id}?token=${encodeURIComponent(expired)}`)
        .expect(401)
      const other = signPhotoAccessToken({ photoId: randomUUID(), exp: Date.now() + 60_000 }, secret)
      await http()
        .get(`/photos/access/${photo.id}?token=${encodeURIComponent(other)}`)
        .expect(401)
      await http().get(`/photos/${photo.id}/file`).expect(401)
      await http().get(`/photos/${photo.id}/file`).set("authorization", as("surveyor-b")).expect(403)
    })
  })

  describe("survey PATCH concurrency", () => {
    it("lets only one of two overlapping PATCHes win", async () => {
      const created = await http()
        .post("/surveys")
        .set("authorization", as("surveyor-a"))
        .send({ ...GEO.A, propertyId: id("RACE"), assessmentYear: "AY_2025_2026" })
        .expect(201)
      const surveyId = (created.body as Body<{ id: string }>).data.id
      const results = await Promise.all(
        Array.from({ length: 8 }, (_, index) =>
          http()
            .patch(`/surveys/${surveyId}`)
            .set("authorization", as("surveyor-a"))
            .send({ respondentName: `Race ${index}` })
        )
      )
      expect(results.some(result => result.status === 200)).toBe(true)
      expect(results.some(result => result.status === 409)).toBe(true)
    })
  })

  describe("nobody can raise their own access", () => {
    it.each(["surveyor-b", "supervisor-a", "qc-a", "pending"])("refuses %s the ADMIN role", async name => {
      const admin = await db.role.findUniqueOrThrow({ where: { name: "ADMIN" } })
      const self = await db.user.findUniqueOrThrow({ where: { clerkUserId: id(name) } })
      await http()
        .post("/users/tenant-roles/assign")
        .set("authorization", as(name))
        .send({ userId: self.id, roleId: admin.id })
        .expect(403)
      await http().post("/users/sync").set("authorization", as(name)).send({ requestedRole: "ADMIN" }).expect(400)
      const roles = await db.userTenantRole.findMany({
        where: { userId: self.id, isActive: true },
        include: { role: true },
      })
      expect(roles.map(row => row.role.name)).not.toContain("ADMIN")
    })
  })

  describe("audited assignment", () => {
    it("writes a ConfigAuditLog row when an administrator assigns a field role", async () => {
      const surveyorRole = await db.role.findUniqueOrThrow({ where: { name: "SURVEYOR" } })
      const target = await db.user.findUniqueOrThrow({ where: { clerkUserId: id("pending") } })
      await http()
        .post("/users/tenant-roles/assign")
        .set("authorization", as("admin"))
        .send({
          userId: target.id,
          roleId: surveyorRole.id,
          allotments: [{ stateId: GEO.A.stateId, districtId: GEO.A.districtId, ulbId: GEO.A.ulbId }],
        })
        .expect(201)
      const audits = await db.configAuditLog.findMany({
        where: { entityType: "UserTenantRole", entityId: target.id, action: "ROLE_ASSIGNED" },
      })
      expect(audits.length).toBeGreaterThan(0)
    })

    it("records survey reassignment in the survey audit trail", async () => {
      const owner = await db.user.findUniqueOrThrow({ where: { clerkUserId: id("surveyor-a") } })
      const next = await db.user.findUniqueOrThrow({ where: { clerkUserId: id("surveyor-a2") } })
      const draft = await db.survey.create({
        data: {
          ...GEO.A,
          propertyId: id("REASSIGN"),
          assessmentYear: "AY_2025_2026",
          createdById: owner.id,
          assignedToId: owner.id,
        },
      })
      await http()
        .post(`/surveys/${draft.id}/assign`)
        .set("authorization", as("supervisor-a"))
        .send({ assigneeId: next.id })
        .expect(201)
      const audits = await db.surveyAudit.findMany({
        where: { surveyId: draft.id, action: "SURVEY_ASSIGNED" },
      })
      expect(audits).toHaveLength(1)
      expect((await db.survey.findUniqueOrThrow({ where: { id: draft.id } })).assignedToId).toBe(next.id)
    })
  })

  describe("retired ETL and survey business rules", () => {
    it("returns 404 for retired ETL routes", async () => {
      await http().get("/etl/status").set("authorization", as("admin")).expect(404)
      await http().post("/etl/reconcile-with-convex").set("authorization", as("admin")).expect(404)
    })

    it("resolves the legal owner instead of a non-owner respondent", async () => {
      const owner = await db.user.findUniqueOrThrow({ where: { clerkUserId: id("surveyor-a") } })
      const survey = await db.survey.create({
        data: {
          ...GEO.A,
          propertyId: id("OWNER-RULE"),
          assessmentYear: "AY_2025_2026",
          respondentName: "Tarun Sikarwar",
          relationshipWithOwner: "Son",
          createdById: owner.id,
          assignedToId: owner.id,
          coOwners: { create: [{ name: "Dhyan Pal Singh", ownerIndex: 1 }] },
        },
      })
      const details = await http().get(`/surveys/${survey.id}`).set("authorization", as("surveyor-a")).expect(200)
      expect((details.body as Body<{ ownerName: string; respondentName: string }>).data.ownerName).toBe(
        "Dhyan Pal Singh"
      )
      expect((details.body as Body<{ respondentName: string }>).data.respondentName).toBe("Tarun Sikarwar")

      const unknown = await db.survey.create({
        data: {
          ...GEO.A,
          propertyId: id("OWNER-UNKNOWN"),
          assessmentYear: "AY_2025_2026",
          respondentName: "Tarun Sikarwar",
          relationshipWithOwner: "Son",
          createdById: owner.id,
          assignedToId: owner.id,
        },
      })
      const unknownDetails = await http()
        .get(`/surveys/${unknown.id}`)
        .set("authorization", as("surveyor-a"))
        .expect(200)
      expect((unknownDetails.body as Body<{ ownerName: string }>).data.ownerName).toBe("Not recorded")
    })

    it("lets an assigned surveyor add optional tenants and hides mobile numbers from read-only viewers", async () => {
      const owner = await db.user.findUniqueOrThrow({ where: { clerkUserId: id("surveyor-a") } })
      const survey = await db.survey.create({
        data: {
          ...GEO.A,
          propertyId: id("RENTAL-1"),
          assessmentYear: "AY_2025_2026",
          occupancyStatus: "FULLY_RENTED",
          createdById: owner.id,
          assignedToId: owner.id,
        },
      })
      const created = await http()
        .post("/survey-rentals")
        .set("authorization", as("surveyor-a"))
        .send({ surveyId: survey.id, tenantName: "Ravi", monthlyRent: "6000.00", tenantMobile: "9876543210" })
        .expect(201)
      const rentalId = (created.body as Body<{ id: string }>).data.id
      await http()
        .post("/survey-rentals")
        .set("authorization", as("surveyor-a"))
        .send({ surveyId: survey.id, tenantName: "Sita", monthlyRent: null })
        .expect(201)

      const editorView = await http()
        .get(`/survey-rentals?surveyId=${survey.id}`)
        .set("authorization", as("surveyor-a"))
        .expect(200)
      expect(
        (editorView.body as Body<Array<{ tenantMobile: string | null }>>).data.some(
          row => row.tenantMobile === "9876543210"
        )
      ).toBe(true)

      const clerkView = await http()
        .get(`/survey-rentals?surveyId=${survey.id}`)
        .set("authorization", as("dept-admin-a"))
        .expect(200)
      expect(
        (clerkView.body as Body<Array<{ tenantMobile: string | null }>>).data.every(row => row.tenantMobile == null)
      ).toBe(true)

      await http()
        .patch(`/survey-rentals/${rentalId}`)
        .set("authorization", as("surveyor-b"))
        .send({ tenantName: "Other" })
        .expect(403)

      await db.survey.update({ where: { id: survey.id }, data: { surveyStatus: "APPROVED", qcStatus: "APPROVED" } })
      await http()
        .post("/survey-rentals")
        .set("authorization", as("surveyor-a"))
        .send({ surveyId: survey.id, tenantName: "Late" })
        .expect(400)
    })

    it("rejects Excel import outside the selected ward", async () => {
      const ExcelJS = (await import("exceljs")).default
      const workbook = new ExcelJS.Workbook()
      const sheet = workbook.addWorksheet("Surveys")
      sheet.addRow(["Property ID", "ULB Code", "Ward Number", "Parcel Number", "Unit / Sub-No", "Property Use"])
      sheet.addRow([id("IMP-1"), GEO.A.ulbId, "1", "00001", "001", "RESIDENTIAL"])
      const buffer = Buffer.from(await workbook.xlsx.writeBuffer())
      await http()
        .post(
          `/imports/surveys/preview?stateId=${GEO.A.stateId}&districtId=${GEO.A.districtId}&ulbId=${GEO.A.ulbId}&wardId=${id("ward-a2")}`
        )
        .set("authorization", as("surveyor-b"))
        .attach("file", buffer, "surveys.xlsx")
        .expect(403)
    })
  })
})
