import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  EXPECTED_ANDROID_PACKAGE,
  EXPECTED_EAS_OWNER,
  EXPECTED_EAS_PROJECT_ID,
  EXPECTED_IOS_BUNDLE,
  collectConfigErrors,
  readMobileAppConfig,
} from "./verify-eas-project.mjs";

function writeFixture({ owner = EXPECTED_EAS_OWNER, projectId = EXPECTED_EAS_PROJECT_ID, rootLeftover = false } = {}) {
  const repoRoot = mkdtempSync(path.join(tmpdir(), "eas-verify-"));
  const mobileRoot = path.join(repoRoot, "apps", "mobile");
  mkdirSync(mobileRoot, { recursive: true });
  writeFileSync(
    path.join(mobileRoot, "app.config.ts"),
    `
export default {
  slug: "mobile",
  owner: "${owner}",
  scheme: "surveyapp",
  ios: { bundleIdentifier: "${EXPECTED_IOS_BUNDLE}" },
  android: { package: "${EXPECTED_ANDROID_PACKAGE}" },
  extra: { eas: { projectId: "${projectId}" } },
};
`,
  );
  writeFileSync(
    path.join(mobileRoot, "eas.json"),
    JSON.stringify(
      {
        build: {
          preview: {
            distribution: "internal",
            environment: "preview",
            android: { buildType: "apk" },
          },
          production: {
            distribution: "store",
            environment: "production",
          },
        },
      },
      null,
      2,
    ),
  );
  if (rootLeftover) {
    writeFileSync(path.join(repoRoot, "eas.json"), "{}\n");
  }
  return { repoRoot, mobileRoot };
}

describe("verify-eas-project config checks", () => {
  it("reads the committed mobile Expo identity", () => {
    const config = readMobileAppConfig();
    assert.equal(config.owner, EXPECTED_EAS_OWNER);
    assert.equal(config.projectId, EXPECTED_EAS_PROJECT_ID);
    assert.equal(config.androidPackage, EXPECTED_ANDROID_PACKAGE);
    assert.equal(config.iosBundle, EXPECTED_IOS_BUNDLE);
  });

  it("accepts a matching fixture", () => {
    const fixture = writeFixture();
    assert.deepEqual(collectConfigErrors(fixture), []);
  });

  it("rejects a leftover root eas.json", () => {
    const fixture = writeFixture({ rootLeftover: true });
    assert.match(collectConfigErrors(fixture).join("\n"), /repo-root eas\.json/);
  });

  it("rejects the previous EAS project ID", () => {
    const fixture = writeFixture({ projectId: "63ac0139-08a9-4ca8-b5e0-d0640a496c57" });
    assert.match(collectConfigErrors(fixture).join("\n"), /extra\.eas\.projectId must be the verified project ID/);
  });

  it("rejects the previous Expo owner", () => {
    const fixture = writeFixture({ owner: "sdvedutech" });
    assert.match(collectConfigErrors(fixture).join("\n"), /owner must be "sikarwar2010"/);
  });
});
