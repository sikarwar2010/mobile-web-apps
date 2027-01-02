import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, it } from "node:test"
import { hi } from "./hi.ts"
import { translate } from "./translate.ts"

const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort()

function appSource(dir: string): string {
  const mobile = (readdirSync(dir, { recursive: true }) as string[])
    .filter((file) => /\.tsx?$/.test(file) && !/hi\.ts$/.test(file))
    .map((file) => readFileSync(path.join(dir, file), "utf8"))
    .join("\n")
  const rentalValidation = readFileSync(
    path.join("..", "..", "packages", "validation", "src", "rental-occupancy.ts"),
    "utf8"
  )
  return `${mobile}\n${rentalValidation}`
}

describe("translate", () => {
  it("falls back to English when Hindi copy is missing", () => {
    assert.equal(translate("hi", "Text nobody translated"), "Text nobody translated")
  })

  it("fills in values in both languages and leaves unknown ones visible", () => {
    assert.equal(translate("en", "Step {step} of {total}", { step: 2, total: 10 }), "Step 2 of 10")
    assert.match(translate("hi", "Step {step} of {total}", { step: 2, total: 10 }), /2.*10/)
    assert.equal(translate("en", "{a} {b}", { a: 1 }), "1 {b}")
  })
})

describe("rental labels", () => {
  it("uses Tenant / Renter copy in English and किराएदार in Hindi", () => {
    assert.equal(translate("en", "Tenant / Renter"), "Tenant / Renter")
    assert.equal(translate("hi", "Tenant / Renter"), "किराएदार")
    assert.equal(translate("hi", "Tenant Name"), "किराएदार का नाम")
    assert.equal(translate("hi", "Monthly Rent"), "मासिक किराया")
    assert.equal(translate("hi", "Rented Property"), "किराए पर दी गई संपत्ति")
    assert.equal(translate("hi", "Rental Details"), "किराए का विवरण")
    assert.equal(translate("hi", "Not disclosed"), "नहीं बताया गया")
  })
})

describe("Hindi copy", () => {
  it("keeps every placeholder", () => {
    for (const [english, hindi] of Object.entries(hi)) {
      assert.deepEqual(placeholders(hindi), placeholders(english), english)
      assert.ok(hindi.trim(), english)
    }
  })

  it("covers the text written in screens and components", () => {
    const source = appSource("src")
    const shown = [
      /\bt\(\s*"((?:[^"\\]|\\.)+)"/g,
      /\b(?:title|label|message|placeholder|actionLabel|confirmLabel|accessibilityLabel)="([^"]+)"/g,
    ].flatMap((pattern) => [...source.matchAll(pattern)].map((match) => match[1]!))
    // Names and abbreviations are the same in both languages.
    const same = new Set(["Ringerlabs", "GPS"])
    const missing = shown.filter((text) => /[a-z]{2}/i.test(text) && !same.has(text) && !(text in hi))
    assert.deepEqual([...new Set(missing)], [])
  })

  it("covers every message a sign-in can end with", () => {
    const root = path.join("src", "features", "auth")
    const files = [
      "lib/clerk-auth-copy.ts",
      "lib/clerk-errors.ts",
      "lib/sign-in-factors.ts",
      "session/profile-identity.ts",
    ]
      .concat(
        readdirSync(path.join(root, "hooks"))
          .filter((file) => /\.ts$/.test(file) && !/\.test\.ts$/.test(file))
          .map((file) => `hooks/${file}`)
      )
      .map((file) => path.join(root, file))
      .concat(path.join("src", "services", "api", "error-messages.ts"))
    const sentences = files.flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/"([A-Z][a-z][^"\n]* [^"\n]*[.?…])"/g)].map((match) => match[1]!)
    )
    assert.ok(sentences.length > 50)
    assert.deepEqual([...new Set(sentences.filter((text) => !(text in hi)))], [])
  })

  it("has no entries for text the app no longer shows", () => {
    const source = appSource("src")
    const stale = Object.keys(hi).filter((english) => !source.includes(english))
    assert.deepEqual(stale, [])
  })
})
