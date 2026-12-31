import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  hasLockCredential,
  isUserUnlocked,
  lockscreenDisabled,
  parseAdbDevices,
  parsePackageVersions,
  parseResolveActivity,
} from "./android-adb.mjs";
import {
  ANDROID_PACKAGE,
  clerkCallbackUri,
  clientVersionsMatch,
  developmentClientUrl,
  nativeFingerprint,
  parseDevelopmentClientStamp,
  shouldRebuildClient,
  wantsForcedRebuild,
} from "./android-client.mjs";
import {
  classifyMetroOwner,
  metroExpoStartArgs,
  metroPackagerEnv,
  metroPackagerUrl,
  metroPort,
  metroStdinAction,
  probeMetroOwner,
  reversePorts,
} from "./android-metro.mjs";
import { javaMajorVersion, resolveSdkRoot } from "./android-sdk.mjs";
import { resolveExecutable } from "./run-process.mjs";

describe("resolveExecutable", () => {
  it("prefers a Windows PATHEXT launcher over an extensionless Unix shim", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "run-process-"));
    writeFileSync(path.join(dir, "pnpm"), "#!/usr/bin/env node\n");
    writeFileSync(path.join(dir, "pnpm.CMD"), "@echo off\n");

    const resolved = resolveExecutable("pnpm", {
      cwd: dir,
      platform: "win32",
      env: {
        PATH: dir,
        PATHEXT: ".COM;.EXE;.BAT;.CMD",
      },
    });

    assert.equal(resolved.toLowerCase(), path.join(dir, "pnpm.CMD").toLowerCase());
  });
});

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
    const expected = path.win32.join("C:\\Users\\dev\\AppData\\Local", "Android", "Sdk");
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

describe("parsePackageVersions", () => {
  it("reads versionName and versionCode from dumpsys package", () => {
    assert.deepEqual(
      parsePackageVersions("    versionCode=1 minSdk=24 targetSdk=36\n    versionName=1.0.0\n"),
      { versionName: "1.0.0", versionCode: 1 },
    );
  });
});

describe("hasLockCredential", () => {
  it("treats NONE and SWIPE as no PIN", () => {
    assert.equal(hasLockCredential("CredentialType: NONE\n"), false);
    assert.equal(hasLockCredential("CredentialType: SWIPE\n"), false);
    assert.equal(hasLockCredential("Password quality: 0\n"), false);
  });

  it("treats PIN, pattern, and password as a credential", () => {
    assert.equal(hasLockCredential("CredentialType: PIN\n"), true);
    assert.equal(hasLockCredential("CredentialType: PATTERN\n"), true);
    assert.equal(hasLockCredential("Password quality: 0x20000\n"), true);
  });

  it("returns null when dumpsys has no credential fields", () => {
    assert.equal(hasLockCredential(""), null);
  });
});

describe("lockscreenDisabled", () => {
  it("parses locksettings get-disabled", () => {
    assert.equal(lockscreenDisabled("true\n"), true);
    assert.equal(lockscreenDisabled("false\n"), false);
    assert.equal(lockscreenDisabled("unknown\n"), null);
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
    assert.equal(wantsForcedRebuild(["node", "android.mjs", "--", "--rebuild"]), true);
    assert.equal(wantsForcedRebuild(["node", "android.mjs"]), false);
  });

  it("rebuilds when installed versionName or versionCode is stale", () => {
    assert.equal(
      shouldRebuildClient({
        force: false,
        installed: true,
        intentOk: true,
        stamp: "same",
        fingerprint: "same",
        versionsMatch: false,
      }),
      true,
    );
  });
});

describe("clientVersionsMatch", () => {
  it("accepts matching config and stamp versions", () => {
    assert.equal(
      clientVersionsMatch({
        installed: { versionName: "1.0.0", versionCode: 1 },
        expected: { versionName: "1.0.0", versionCode: 1 },
        stamp: { versionName: "1.0.0", versionCode: 1 },
      }),
      true,
    );
  });

  it("rejects a versionName that does not match app config", () => {
    assert.equal(
      clientVersionsMatch({
        installed: { versionName: "0.9.0", versionCode: 1 },
        expected: { versionName: "1.0.0", versionCode: null },
        stamp: { versionName: null, versionCode: null },
      }),
      false,
    );
  });

  it("does not rebuild solely because dumpsys versions could not be read", () => {
    assert.equal(
      clientVersionsMatch({
        installed: { versionName: null, versionCode: null },
        expected: { versionName: "1.0.0", versionCode: null },
        stamp: { versionName: "1.0.0", versionCode: 1 },
      }),
      true,
    );
  });
});

describe("parseDevelopmentClientStamp", () => {
  it("reads legacy fingerprint-only stamps", () => {
    assert.deepEqual(parseDevelopmentClientStamp('{"fingerprint":"abc"}\n'), {
      fingerprint: "abc",
      versionName: null,
      versionCode: null,
    });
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

describe("metroPort", () => {
  it("prefers CLI port flags over EXPO_METRO_PORT", () => {
    assert.equal(metroPort({ EXPO_METRO_PORT: "8081" }, ["--port", "9000"]), 9000);
    assert.equal(metroPort({ EXPO_METRO_PORT: "8081" }, ["--port=9000"]), 9000);
    assert.equal(metroPort({ EXPO_METRO_PORT: "8081" }, ["-p", "9000"]), 9000);
    assert.equal(metroPort({ EXPO_METRO_PORT: "8081" }, ["-p=9000"]), 9000);
    assert.equal(metroPort({ EXPO_METRO_PORT: "9000" }, ["--clear"]), 9000);
    assert.equal(metroPort({}, []), 8081);
  });
});

describe("metroExpoStartArgs", () => {
  it("starts a development-client bundler and drops Android open flags", () => {
    assert.deepEqual(metroExpoStartArgs(["--android", "-a", "--clear", "--android=true"], 8081), [
      "start",
      "--dev-client",
      "--port",
      "8081",
      "--clear",
    ]);
  });

  it("replaces space and equals port flags with the resolved port", () => {
    assert.deepEqual(metroExpoStartArgs(["--port", "9000", "--clear"], 9000), [
      "start",
      "--dev-client",
      "--port",
      "9000",
      "--clear",
    ]);
    assert.deepEqual(metroExpoStartArgs(["--port=9000"], 9000), [
      "start",
      "--dev-client",
      "--port",
      "9000",
    ]);
  });
});

describe("metroStdinAction", () => {
  it("maps a to the verified Android launcher and forwards other Expo keys", () => {
    assert.equal(metroStdinAction("a"), "android");
    assert.equal(metroStdinAction("A"), "android");
    assert.equal(metroStdinAction("r"), "forward");
    assert.equal(metroStdinAction("j"), "forward");
    assert.equal(metroStdinAction("m"), "forward");
    assert.equal(metroStdinAction("c"), "forward");
    assert.equal(metroStdinAction("\u0003"), "interrupt");
  });
});

describe("metroPackagerEnv", () => {
  it("pins emulator Metro to localhost and leaves physical devices on LAN selection", () => {
    assert.equal(
      metroPackagerEnv({ ANDROID_SERIAL: "emulator-5554" }).REACT_NATIVE_PACKAGER_HOSTNAME,
      "localhost",
    );
    assert.equal(metroPackagerEnv({ ANDROID_SERIAL: "FA8251" }).REACT_NATIVE_PACKAGER_HOSTNAME, undefined);
  });
});

describe("probeMetroOwner", () => {
  it("classifies this project, a foreign owner, a hung listener, and a free port", async () => {
    const mobileRoot = path.resolve("/repo/apps/mobile");

    const ours = createServer((request, response) => {
      response.setHeader("X-React-Native-Project-Root", encodeURI(mobileRoot));
      response.end("packager-status:running");
    });
    const foreign = createServer((request, response) => {
      response.setHeader("X-React-Native-Project-Root", encodeURI("/repo/apps/other"));
      response.end("packager-status:running");
    });
    const hung = createServer(() => {});

    const listen = (server) =>
      new Promise((resolve) => {
        server.listen(0, "127.0.0.1", () => resolve(server.address().port));
      });
    const close = (server) =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });

    const oursPort = await listen(ours);
    const foreignPort = await listen(foreign);
    const hungPort = await listen(hung);
    const free = createServer();
    const freePort = await listen(free);
    await close(free);
    try {
      assert.equal(await probeMetroOwner({ port: oursPort, mobileRoot, timeoutMs: 500 }), "ours");
      assert.equal(await probeMetroOwner({ port: foreignPort, mobileRoot, timeoutMs: 500 }), "foreign");
      assert.equal(await probeMetroOwner({ port: hungPort, mobileRoot, timeoutMs: 300 }), "busy");
      assert.equal(await probeMetroOwner({ port: freePort, mobileRoot, timeoutMs: 300 }), "free");
    } finally {
      await close(ours);
      await close(foreign);
      hung.closeAllConnections?.();
      await close(hung);
    }
  });
});
