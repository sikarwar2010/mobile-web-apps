import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { isUserUnlocked, parseAdbDevices, parseResolveActivity } from "./android-adb.mjs";
import {
  ANDROID_PACKAGE,
  clerkCallbackUri,
  developmentClientUrl,
  nativeFingerprint,
  shouldRebuildClient,
  wantsForcedRebuild,
} from "./android-client.mjs";
import { classifyMetroOwner, metroPackagerUrl, reversePorts } from "./android-metro.mjs";
import { javaMajorVersion, resolveSdkRoot } from "./android-sdk.mjs";

describe("resolveSdkRoot", () => {
  it("prefers ANDROID_HOME, then ANDROID_SDK_ROOT", () => {
    assert.equal(
      resolveSdkRoot({
        env: { ANDROID_HOME: "D:\\sdk", ANDROID_SDK_ROOT: "E:\\other" },
        platform: "win32",
        homedir: "C:\\Users\\dev",
        localAppData: "C:\\Users\\dev\\AppData\\Local",
        existsSync: () => true,
      }),
      "D:\\sdk",
    );
    assert.equal(
      resolveSdkRoot({
        env: { ANDROID_SDK_ROOT: "E:\\sdk" },
        platform: "win32",
        homedir: "C:\\Users\\dev",
        localAppData: "C:\\Users\\dev\\AppData\\Local",
        existsSync: () => true,
      }),
      "E:\\sdk",
    );
  });

  it("falls back to the standard Windows SDK folder when env vars are unset", () => {
    const expected = path.join("C:\\Users\\dev\\AppData\\Local", "Android", "Sdk");
    assert.equal(
      resolveSdkRoot({
        env: {},
        platform: "win32",
        homedir: "C:\\Users\\dev",
        localAppData: "C:\\Users\\dev\\AppData\\Local",
        existsSync: (candidate) => candidate === expected,
      }),
      expected,
    );
  });

  it("falls back to the standard macOS and Linux SDK folders", () => {
    assert.equal(
      resolveSdkRoot({
        env: {},
        platform: "darwin",
        homedir: "/Users/dev",
        existsSync: (candidate) => candidate === "/Users/dev/Library/Android/sdk",
      }),
      "/Users/dev/Library/Android/sdk",
    );
    assert.equal(
      resolveSdkRoot({
        env: {},
        platform: "linux",
        homedir: "/home/dev",
        existsSync: (candidate) => candidate === "/home/dev/Android/Sdk",
      }),
      "/home/dev/Android/Sdk",
    );
  });

  it("returns an empty string when no SDK folder exists", () => {
    assert.equal(
      resolveSdkRoot({
        env: {},
        platform: "win32",
        homedir: "C:\\Users\\dev",
        localAppData: "C:\\Users\\dev\\AppData\\Local",
        existsSync: () => false,
      }),
      "",
    );
  });
});

describe("javaMajorVersion", () => {
  it("reads modern and legacy java -version output", () => {
    assert.equal(javaMajorVersion('openjdk version "17.0.14" 2025-01-21'), 17);
    assert.equal(javaMajorVersion('java version "1.8.0_401"'), 8);
  });
});

describe("parseAdbDevices", () => {
  it("skips headers and keeps serial plus state", () => {
    assert.deepEqual(
      parseAdbDevices("List of devices attached\nemulator-5554\tdevice\nFA8251\toffline\n"),
      [
        { serial: "emulator-5554", state: "device" },
        { serial: "FA8251", state: "offline" },
      ],
    );
  });
});

describe("isUserUnlocked", () => {
  it("treats RUNNING_UNLOCKED as ready even if the lock screen is showing later", () => {
    assert.equal(
      isUserUnlocked({
        dumpsysUser: "Started users state: [0=RUNNING_UNLOCKED]",
        ceAvailable: "",
      }),
      true,
    );
  });

  it("treats RUNNING_LOCKED as not launch-ready", () => {
    assert.equal(
      isUserUnlocked({
        dumpsysUser: "Started users state: [0=RUNNING_LOCKED]",
        ceAvailable: "true",
      }),
      false,
    );
  });

  it("falls back to credential-encrypted storage when dumpsys has no user state", () => {
    assert.equal(isUserUnlocked({ dumpsysUser: "", ceAvailable: "true" }), true);
    assert.equal(isUserUnlocked({ dumpsysUser: "", ceAvailable: "" }), false);
  });
});

describe("parseResolveActivity", () => {
  it("accepts only the project package", () => {
    assert.equal(
      parseResolveActivity(`priority=0\n${ANDROID_PACKAGE}/.MainActivity\n`, ANDROID_PACKAGE),
      true,
    );
    assert.equal(parseResolveActivity("No activity found\n", ANDROID_PACKAGE), false);
    assert.equal(parseResolveActivity("host.exp.exponent/.MainActivity\n", ANDROID_PACKAGE), false);
  });
});

describe("developmentClientUrl", () => {
  it("opens the generated scheme against localhost Metro", () => {
    assert.equal(
      developmentClientUrl({
        scheme: "exp+mobile",
        packagerUrl: metroPackagerUrl({ emulator: true, metroPort: 8081, lanHost: "192.168.1.5" }),
      }),
      "exp+mobile://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8081",
    );
  });

  it("keeps a LAN packager URL for a physical phone", () => {
    assert.equal(
      metroPackagerUrl({ emulator: false, metroPort: 8081, lanHost: "192.168.1.5" }),
      "http://192.168.1.5:8081",
    );
  });

  it("does not change the Clerk OAuth callback", () => {
    assert.equal(clerkCallbackUri(), "surveyapp://sso-callback");
  });
});

describe("shouldRebuildClient", () => {
  it("rebuilds when the package, intent, or fingerprint is stale", () => {
    assert.equal(
      shouldRebuildClient({
        force: false,
        installed: false,
        intentOk: false,
        stamp: "abc",
        fingerprint: "abc",
      }),
      true,
    );
    assert.equal(
      shouldRebuildClient({
        force: false,
        installed: true,
        intentOk: false,
        stamp: "abc",
        fingerprint: "abc",
      }),
      true,
    );
    assert.equal(
      shouldRebuildClient({
        force: false,
        installed: true,
        intentOk: true,
        stamp: "old",
        fingerprint: "new",
      }),
      true,
    );
  });

  it("skips Gradle when the installed client and fingerprint match", () => {
    assert.equal(
      shouldRebuildClient({
        force: false,
        installed: true,
        intentOk: true,
        stamp: "same",
        fingerprint: "same",
      }),
      false,
    );
  });

  it("does not rebuild solely because the stamp has not been written yet", () => {
    assert.equal(
      shouldRebuildClient({
        force: false,
        installed: true,
        intentOk: true,
        stamp: null,
        fingerprint: "current",
      }),
      false,
    );
  });

  it("honors --build and --rebuild", () => {
    assert.equal(wantsForcedRebuild(["node", "android.mjs", "--build"]), true);
    assert.equal(wantsForcedRebuild(["node", "android.mjs", "--rebuild"]), true);
    assert.equal(wantsForcedRebuild(["node", "android.mjs"]), false);
  });
});

describe("nativeFingerprint", () => {
  it("changes when a native config file or maps env value changes", () => {
    const root = mkdtempSync(path.join(tmpdir(), "android-fp-"));
    mkdirSync(path.join(root, "plugins"));
    writeFileSync(path.join(root, "package.json"), '{"name":"mobile"}\n');
    writeFileSync(path.join(root, "app.config.ts"), "export default {}\n");
    writeFileSync(path.join(root, "eas.json"), "{}\n");
    writeFileSync(path.join(root, "plugins", "guard.js"), "module.exports = {}\n");
    const first = nativeFingerprint({
      mobileRoot: root,
      repoRoot: root,
      env: { APP_ENV: "development", EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY: "one" },
    });
    writeFileSync(path.join(root, "app.config.ts"), "export default { name: 'changed' }\n");
    const second = nativeFingerprint({
      mobileRoot: root,
      repoRoot: root,
      env: { APP_ENV: "development", EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY: "one" },
    });
    const third = nativeFingerprint({
      mobileRoot: root,
      repoRoot: root,
      env: { APP_ENV: "development", EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_API_KEY: "two" },
    });
    assert.notEqual(first, second);
    assert.notEqual(second, third);
  });
});

describe("classifyMetroOwner", () => {
  it("reuses this project's Metro and rejects a foreign owner", () => {
    const mobileRoot = path.resolve("/repo/apps/mobile");
    assert.equal(
      classifyMetroOwner({
        reachable: true,
        projectRoot: mobileRoot,
        mobileRoot,
      }),
      "ours",
    );
    assert.equal(
      classifyMetroOwner({
        reachable: true,
        projectRoot: path.resolve("/repo/apps/other"),
        mobileRoot,
      }),
      "foreign",
    );
    assert.equal(
      classifyMetroOwner({
        reachable: false,
        projectRoot: "",
        mobileRoot,
      }),
      "free",
    );
  });
});

describe("reversePorts", () => {
  it("includes Metro and the Nest API", () => {
    assert.deepEqual(reversePorts(8081), {
      metro: [8081, 8082, 19000, 19001],
      api: 4000,
    });
  });
});
