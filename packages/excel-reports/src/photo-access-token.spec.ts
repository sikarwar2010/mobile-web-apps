import { describe, expect, it } from "@jest/globals"
import { buildPhotoAccessUrl, signPhotoAccessToken, verifyPhotoAccessToken } from "./photo-access-token.js"

describe("photo access tokens", () => {
  const secret = "test-photo-secret"

  it("round-trips a bound photo id and rejects a forged or expired token", () => {
    const token = signPhotoAccessToken({ photoId: "photo-1", exp: Date.now() + 60_000, jobId: "job-1" }, secret)
    expect(verifyPhotoAccessToken(token, secret)).toMatchObject({ photoId: "photo-1", jobId: "job-1" })
    expect(() => verifyPhotoAccessToken(`${token}x`, secret)).toThrow(/signature/)
    const expired = signPhotoAccessToken({ photoId: "photo-1", exp: Date.now() - 1 }, secret)
    expect(() => verifyPhotoAccessToken(expired, secret)).toThrow(/expired/)
  })

  it("builds a photo-id URL without object keys", () => {
    const url = buildPhotoAccessUrl("https://backend.example.test/", "photo-1", "tok.sig")
    expect(url).toBe("https://backend.example.test/photos/access/photo-1?token=tok.sig")
    expect(url).not.toContain("/api/storage/")
    expect(url).not.toContain("uploads/")
  })
})
