import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, it } from "node:test"
import { hi } from "./hi.ts"
import { translate } from "./translate.ts"

const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort()

function appSource(dir: string): string {
  return (readdirSync(dir, { recursive: true }) as string[])
    .filter((file) => /\.tsx?$/.test(file) && !/hi\.ts$/.test(file))
    .map((file) => readFileSync(path.join(dir, file), "utf8"))
    .join("\n")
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
    const same = new Set(["SDV EduTech", "GPS"])
    const missing = shown.filter((text) => /[a-z]{2}/i.test(text) && !same.has(text) && !(text in hi))
    assert.deepEqual([...new Set(missing)], [])
  })

  it("has no entries for text the app no longer shows", () => {
    const source = appSource("src")
    const stale = Object.keys(hi).filter((english) => !source.includes(english))
    assert.deepEqual(stale, [])
  })
})
