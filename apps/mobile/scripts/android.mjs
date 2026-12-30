/**
 * Ensure an Android emulator/device is online, unlocked, and running the current
 * development build, then open that build against Metro.
 *
 * Cross-platform (Windows / macOS / Linux). Does not hardcode AVD names.
 *
 *   --build / --rebuild   rebuild and reinstall after a native dependency or app.config.ts change
 *   --ensure-only         boot, unlock, verify/install the client, reverse ports; do not start Metro
 *
 * When this app's Metro already runs (`pnpm dev`), an emulator opens the app from it and no second Metro starts.
 *
 * Expo CLI waits only for the boot animation. After a reboot the user is still
 * RUNNING_LOCKED, so opening exp+mobile:// fails with "Activity not started, unable to resolve Intent".
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import windowsBuildMirror from "../plugins/windows-build-mirror.js";
import {
  hasLockCredential,
  isEmulatorSerial,
  isUserUnlocked,
  lockscreenDisabled,
  parseAdbDevices,
  parsePackageVersions,
  parseResolveActivity,
} from "./android-adb.mjs";
import {
  clerkCallbackUri,
  clientVersionsMatch,
  developmentClientStampPath,
  developmentClientUrl,
  nativeFingerprint,
  parseDevelopmentClientStamp,
  shouldRebuildClient,
  wantsForcedRebuild,
} from "./android-client.mjs";
import { classifyMetroOwner, metroPackagerUrl, pickLanHost, reversePorts } from "./android-metro.mjs";
import { MOBILE_ROOT, REPO_ROOT, SHORT_BUILD_ROOT } from "./android-paths.mjs";
import { javaMajorVersion, resolveSdkRoot, sdkExecutable } from "./android-sdk.mjs";
import { spawnPackageBin, spawnPackageBinSync, spawnProcessSync } from "./run-process.mjs";
import { guardedMetroEnv } from "./metro-policy.mjs";

const { MAX_BUILD_ROOT_LENGTH, MIRROR_MARKER } = windowsBuildMirror;

const BOOT_TIMEOUT_MS = 180_000;
const UNLOCK_TIMEOUT_MS = 300_000;
const METRO_READY_TIMEOUT_MS = 120_000;
const POLL_MS = 2_000;
const METRO_PORT = Number.parseInt(process.env.EXPO_METRO_PORT ?? "8081", 10) || 8081;

function fail(message) {
  console.error(`[android] ${message}`);
  process.exit(1);
}

function sdkRoot() {
  return resolveSdkRoot();
}

function toolPath(root, ...segments) {
  return path.join(root, ...segments);
}

function run(bin, args, opts = {}) {
  const result = spawnProcessSync(bin, args, {
    encoding: "utf8",
    windowsHide: true,
    ...opts,
  });
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    error: result.error,
  };
}

function javaVersionOutput() {
  const javaBin = process.env.JAVA_HOME
    ? path.join(process.env.JAVA_HOME, "bin", sdkExecutable("java"))
    : sdkExecutable("java");
  const result = run(javaBin, ["-version"]);
  return `${result.stderr}\n${result.stdout}`;
}

function requireSdk() {
  const root = sdkRoot();
  if (!root) {
    fail(
      "Android SDK not found. Set ANDROID_HOME or ANDROID_SDK_ROOT, or install Android Studio.\n" +
        "Default locations: %LOCALAPPDATA%\\Android\\Sdk (Windows), ~/Library/Android/sdk (macOS), ~/Android/Sdk (Linux).",
    );
  }
  const adb = toolPath(root, "platform-tools", sdkExecutable("adb"));
  if (!existsSync(adb)) fail(`adb not found at ${adb}`);
  return { root, adb, emulator: toolPath(root, "emulator", sdkExecutable("emulator")) };
}

function requireJdk17() {
  const versionOutput = javaVersionOutput();
  const major = javaMajorVersion(versionOutput);
  if (major !== 17) {
    fail(
      `JDK 17 is required for the Android development build (found ${major ?? "no java on PATH or JAVA_HOME"}).\n` +
        versionOutput.trim(),
    );
  }
}

function listDevices(adb) {
  return parseAdbDevices(run(adb, ["devices"]).stdout);
}

function onlineDevices(adb) {
  return listDevices(adb).filter((device) => device.state === "device");
}

function hasOfflineEmulator(adb) {
  return listDevices(adb).some((device) => device.state === "offline" && isEmulatorSerial(device.serial));
}

function startAdb(adb) {
  run(adb, ["start-server"]);
}

function resetAdb(adb) {
  console.log("[android] Resetting ADB…");
  run(adb, ["kill-server"]);
  run(adb, ["start-server"]);
}

function listAvds(emulatorBin) {
  if (!existsSync(emulatorBin)) fail(`emulator binary not found at ${emulatorBin}`);
  const { stdout, status, stderr } = run(emulatorBin, ["-list-avds"]);
  if (status !== 0) fail(stderr || "Failed to list AVDs");
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function pickAvd(avds) {
  const preferred = process.env.ANDROID_AVD?.trim();
  if (preferred) {
    if (!avds.includes(preferred)) {
      fail(`ANDROID_AVD=${preferred} not found. Available: ${avds.join(", ") || "(none)"}`);
    }
    return preferred;
  }
  if (avds.length === 0) fail("No AVDs found. Create one in Android Studio → Device Manager.");
  if (avds.length > 1) {
    console.log(
      `[android] Multiple AVDs found (${avds.join(", ")}). Using "${avds[0]}".\n` +
        "          Set ANDROID_AVD=<name> to choose a different one.",
    );
  }
  return avds[0];
}

function startEmulator(emulatorBin, avd, root) {
  console.log(`[android] Starting emulator "${avd}" (cold boot, no snapshot)…`);
  const child = spawn(emulatorBin, ["-avd", avd, "-no-snapshot-load"], {
    detached: true,
    stdio: "ignore",
    windowsHide: false,
    env: {
      ...process.env,
      ANDROID_HOME: root,
      ANDROID_SDK_ROOT: root,
    },
  });
  child.unref();
}

function bootCompleted(adb, serial) {
  const { stdout, status } = run(adb, ["-s", serial, "shell", "getprop", "sys.boot_completed"]);
  return status === 0 && stdout.trim() === "1";
}

async function sleep(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForBootedDevice(adb) {
  const deadline = Date.now() + BOOT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (onlineDevices(adb).length === 0 && hasOfflineEmulator(adb)) {
      console.log("[android] Emulator reported offline — resetting ADB…");
      resetAdb(adb);
    }

    const online = onlineDevices(adb);
    for (const device of online) {
      if (bootCompleted(adb, device.serial)) {
        console.log(`[android] Device booted: ${device.serial}`);
        return device.serial;
      }
      console.log(`[android] Waiting for boot: ${device.serial}…`);
    }

    if (online.length === 0) console.log("[android] Waiting for emulator/device…");
    await sleep(POLL_MS);
  }

  fail(
    "Timed out waiting for a booted Android device.\n" +
      "  1. Close any hung emulator windows / Task Manager → qemu-system-x86_64\n" +
      "  2. Android Studio → Device Manager → Cold Boot Now\n" +
      '  3. Confirm: adb devices  (state must be "device", not "offline")\n' +
      "  4. Re-run: pnpm mobile:android\n" +
      "If the AVD uses a *ps16k* system image and keeps failing, create a new AVD\n" +
      "with a standard google_apis image (non-ps16k).",
  );
}

function readUnlockState(adb, serial) {
  return {
    dumpsysUser: run(adb, ["-s", serial, "shell", "dumpsys", "user"]).stdout,
    ceAvailable: run(adb, ["-s", serial, "shell", "getprop", "sys.user.0.ce_available"]).stdout,
  };
}

function wakeAndDismissKeyguard(adb, serial) {
  run(adb, ["-s", serial, "shell", "input", "keyevent", "KEYCODE_WAKEUP"]);
  run(adb, ["-s", serial, "shell", "wm", "dismiss-keyguard"]);
}

function deviceHasLockCredential(adb, serial) {
  const fromDump = hasLockCredential(run(adb, ["-s", serial, "shell", "dumpsys", "lock_settings"]).stdout);
  if (fromDump !== null) return fromDump;
  const disabled = lockscreenDisabled(run(adb, ["-s", serial, "shell", "locksettings", "get-disabled"]).stdout);
  if (disabled === true) return false;
  if (disabled === false) return true;
  return true;
}

/** Until the first unlock after a boot, Android reports installed apps as "Activity not started, unable to resolve Intent". */
async function waitForUnlock(adb, serial) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (isUserUnlocked(readUnlockState(adb, serial))) return;
    await sleep(POLL_MS);
  }

  wakeAndDismissKeyguard(adb, serial);
  await sleep(POLL_MS);
  if (isUserUnlocked(readUnlockState(adb, serial))) return;

  const hasCredential = deviceHasLockCredential(adb, serial);
  if (hasCredential) {
    console.log(`[android] ${serial} is locked. Unlock it with its PIN or pattern to continue…`);
  } else {
    console.log(`[android] ${serial} has no PIN. Dismissing the keyguard…`);
  }

  const isAsleep = () =>
    /mWakefulness=(Asleep|Dozing)/.test(run(adb, ["-s", serial, "shell", "dumpsys", "power"]).stdout);

  const deadline = Date.now() + UNLOCK_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await sleep(POLL_MS);
    if (isUserUnlocked(readUnlockState(adb, serial))) return;
    if (!hasCredential || (isEmulatorSerial(serial) && isAsleep())) wakeAndDismissKeyguard(adb, serial);
  }
  fail("Timed out waiting for the device to be unlocked. Unlock it, then run the command again.");
}

async function ensureAndroidDevice({ adb, emulator, root }) {
  if (onlineDevices(adb).length === 0) {
    startAdb(adb);
    if (onlineDevices(adb).length === 0 && hasOfflineEmulator(adb)) {
      console.log(
        "[android] Found offline emulator entry. Resetting ADB; if it persists,\n" +
          "          kill qemu-system-x86_64.exe in Task Manager, then retry.",
      );
      resetAdb(adb);
      await sleep(1500);
      if (hasOfflineEmulator(adb) && onlineDevices(adb).length === 0) {
        fail(
          "Emulator is stuck offline (ADB port 5554 race).\n" +
            "Kill qemu-system-x86_64.exe / emulator.exe in Task Manager, then:\n" +
            "  adb kill-server && adb start-server && pnpm mobile:android",
        );
      }
    }
  }

  const online = onlineDevices(adb);
  if (online.length === 0) {
    startEmulator(emulator, pickAvd(listAvds(emulator)), root);
  } else {
    console.log(`[android] Using already-connected device: ${online.map((device) => device.serial).join(", ")}`);
  }

  return waitForBootedDevice(adb);
}

function readAppIdentity() {
  const result = spawnPackageBinSync("expo", ["config", "--type", "public", "--json"], {
    cwd: MOBILE_ROOT,
    from: MOBILE_ROOT,
    encoding: "utf8",
    windowsHide: true,
  });
  const status = result.status ?? 1;
  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";
  try {
    const config = JSON.parse(stdout.slice(stdout.indexOf("{")));
    const packageName = config.android.package;
    if (status === 0 && typeof packageName === "string" && packageName) {
      const getDefaultScheme = createRequire(path.join(MOBILE_ROOT, "package.json"))("expo-dev-client/getDefaultScheme");
      const versionName = typeof config.version === "string" && config.version ? config.version : null;
      const versionCode = Number.isInteger(config.android?.versionCode) ? config.android.versionCode : null;
      return { packageName, scheme: getDefaultScheme(config), versionName, versionCode };
    }
  } catch {
    // Reported below with the CLI output.
  }
  fail(`Could not read android.package from app.config.ts.\n${stderr || stdout}`);
}

function isInstalled(adb, serial, packageName) {
  const { stdout } = run(adb, ["-s", serial, "shell", "pm", "list", "packages", packageName]);
  return stdout.split(/\r?\n/).some((line) => line.trim() === `package:${packageName}`);
}

function resolvesUri(adb, serial, packageName, uri) {
  const result = run(adb, [
    "-s",
    serial,
    "shell",
    "cmd",
    "package",
    "resolve-activity",
    "--brief",
    "-a",
    "android.intent.action.VIEW",
    "-c",
    "android.intent.category.BROWSABLE",
    "-d",
    uri,
    "-p",
    packageName,
  ]);
  return result.status === 0 && parseResolveActivity(result.stdout, packageName);
}

function clientIntentsOk(adb, serial, { packageName, scheme }) {
  return (
    resolvesUri(adb, serial, packageName, `${scheme}://expo-development-client/`) &&
    resolvesUri(adb, serial, packageName, clerkCallbackUri())
  );
}

function readStamp(stampPath) {
  try {
    return parseDevelopmentClientStamp(readFileSync(stampPath, "utf8"));
  } catch {
    return parseDevelopmentClientStamp("");
  }
}

function writeStamp(stampPath, { fingerprint, versionName, versionCode }) {
  mkdirSync(path.dirname(stampPath), { recursive: true });
  writeFileSync(stampPath, `${JSON.stringify({ fingerprint, versionName, versionCode })}\n`);
}

function readInstalledVersions(adb, serial, packageName) {
  return parsePackageVersions(run(adb, ["-s", serial, "shell", "dumpsys", "package", packageName]).stdout);
}

function inspectInstalledClient(adb, serial, app, stampPath, fingerprint, { force }) {
  const stamp = readStamp(stampPath);
  const installed = isInstalled(adb, serial, app.packageName);
  const intentOk = installed && clientIntentsOk(adb, serial, app);
  const versions = installed
    ? readInstalledVersions(adb, serial, app.packageName)
    : { versionName: null, versionCode: null };
  const versionsMatch = !installed || clientVersionsMatch({ installed: versions, expected: app, stamp });
  return {
    stamp,
    installed,
    intentOk,
    versions,
    versionsMatch,
    rebuild: shouldRebuildClient({
      force,
      installed,
      intentOk,
      stamp: stamp.fingerprint,
      fingerprint,
      versionsMatch,
    }),
  };
}

function assertNativeProjectMatches(packageName) {
  const gradleFile = path.join(MOBILE_ROOT, "android", "app", "build.gradle");
  if (!existsSync(gradleFile)) return;
  const generated = /applicationId\s+['"]([^'"]+)['"]/.exec(readFileSync(gradleFile, "utf8"))?.[1];
  if (generated === packageName) return;
  fail(
    `android/ was generated for "${generated ?? "unknown"}", but app.config.ts uses "${packageName}".\n` +
      "Regenerate it, then retry:\n" +
      "  pnpm --filter mobile exec expo prebuild --platform android --clean",
  );
}

async function metroOwner() {
  const urls = [`http://127.0.0.1:${METRO_PORT}/status`, `http://localhost:${METRO_PORT}/status`];
  let lastError;
  for (const url of urls) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok || (await response.text()).trim() !== "packager-status:running") return "foreign";
      const projectRoot = decodeURI(response.headers.get("X-React-Native-Project-Root") ?? "");
      return classifyMetroOwner({ reachable: true, projectRoot, mobileRoot: MOBILE_ROOT });
    } catch (error) {
      lastError = error;
      const cause = error instanceof Error ? error.cause : undefined;
      if (cause && typeof cause === "object" && "code" in cause && cause.code === "ECONNREFUSED") continue;
    }
  }
  if (lastError instanceof Error && lastError.name === "TimeoutError") return "busy";
  const cause = lastError instanceof Error ? lastError.cause : undefined;
  if (cause && typeof cause === "object" && "code" in cause && cause.code === "ECONNREFUSED") return "free";
  return "free";
}

async function assertMetroPortAvailable() {
  const owner = await metroOwner();
  if (owner === "ours" || owner === "free") return owner;
  fail(
    `Port ${METRO_PORT} is used by ${owner === "busy" ? "a program that does not answer, probably a busy Metro" : "another program or project"}. ` +
      "Stop it, or set EXPO_METRO_PORT to a free port, then retry.",
  );
}

function packagerUrlFor(serial) {
  return metroPackagerUrl({
    emulator: isEmulatorSerial(serial),
    metroPort: METRO_PORT,
    lanHost: pickLanHost(os.networkInterfaces()),
  });
}

function openDevelopmentClient(adb, serial, app) {
  const url = developmentClientUrl({ scheme: app.scheme, packagerUrl: packagerUrlFor(serial) });
  console.log(`[android] Opening ${url}`);
  const { status, stdout, stderr } = run(adb, [
    "-s",
    serial,
    "shell",
    `am start -W -a android.intent.action.VIEW -d '${url}' -p ${app.packageName}`,
  ]);
  const output = `${stdout}\n${stderr}`.trim();
  if (status !== 0 || /^Error/m.test(output) || /unable to resolve Intent/i.test(output)) {
    fail(`Could not open ${app.packageName}.\n${output}`);
  }
  console.log(`[android] Opened ${app.packageName}.`);
}

function prepareMetro(adb, serial) {
  const ports = reversePorts(METRO_PORT);
  for (const port of ports.metro) {
    const { status, stderr } = run(adb, ["-s", serial, "reverse", `tcp:${port}`, `tcp:${port}`]);
    if (status !== 0 && port === METRO_PORT) {
      fail(`adb reverse tcp:${port} failed: ${(stderr || "").trim() || `exit ${status}`}`);
    }
    if (status !== 0) {
      console.warn(`[android] adb reverse tcp:${port} failed: ${(stderr || "").trim() || `exit ${status}`}`);
    }
  }
  const apiReverse = run(adb, ["-s", serial, "reverse", `tcp:${ports.api}`, `tcp:${ports.api}`]);
  if (apiReverse.status !== 0) {
    console.warn(
      `[android] adb reverse tcp:${ports.api} failed: ${(apiReverse.stderr || "").trim() || `exit ${apiReverse.status}`}. ` +
        "The emulator can still reach Nest at http://10.0.2.2:4000.",
    );
  } else {
    console.log(`[android] adb reverse ready for Metro and API port ${ports.api}.`);
  }
}

function androidEnv(serial, root) {
  const env = {
    ...process.env,
    ANDROID_HOME: root,
    ANDROID_SDK_ROOT: root,
    ANDROID_SERIAL: serial,
    APP_ENV: process.env.APP_ENV?.trim() || "development",
  };
  if (isEmulatorSerial(serial)) env.REACT_NATIVE_PACKAGER_HOSTNAME = "localhost";
  return env;
}

function runStep(command, args, cwd, env) {
  const label = [command, ...args].join(" ");
  console.log(`[android] ${label} (in ${cwd})`);
  const { status } = spawnProcessSync(command, args, { cwd, stdio: "inherit", env });
  if (status !== 0) fail(`Failed: ${label}`);
}

function mirrorRepository() {
  if (path.relative(REPO_ROOT, SHORT_BUILD_ROOT) === "") {
    fail(`${SHORT_BUILD_ROOT} is only the build copy. Run this command from the repository itself.`);
  }
  if (SHORT_BUILD_ROOT.length > MAX_BUILD_ROOT_LENGTH) {
    fail(
      `The build folder ${SHORT_BUILD_ROOT} is too long. Set ANDROID_BUILD_ROOT to a folder of at most ` +
        `${MAX_BUILD_ROOT_LENGTH} characters, for example C:\\sb.`,
    );
  }
  const marker = path.join(SHORT_BUILD_ROOT, MIRROR_MARKER);
  if (existsSync(SHORT_BUILD_ROOT) && !existsSync(marker) && readdirSync(SHORT_BUILD_ROOT).length > 0) {
    fail(
      `${SHORT_BUILD_ROOT} already exists and was not created by this script.\n` +
        "Set ANDROID_BUILD_ROOT to another short folder, for example C:\\sb.",
    );
  }
  mkdirSync(SHORT_BUILD_ROOT, { recursive: true });
  writeFileSync(marker, `Build mirror of ${REPO_ROOT}. Safe to delete.\n`);

  const skippedFolders = ["node_modules", ".git", ".turbo", ".next", ".expo", "dist", ".swarm", ".claude-flow"];
  const rootEnvFiles = readdirSync(REPO_ROOT).filter((name) => name.startsWith(".env"));
  const { status, stdout } = run("robocopy", [
    REPO_ROOT,
    SHORT_BUILD_ROOT,
    "/MIR",
    "/NFL",
    "/NDL",
    "/NJH",
    "/NJS",
    "/NP",
    "/R:1",
    "/W:1",
    "/XD",
    ...skippedFolders,
    path.join(MOBILE_ROOT, "android"),
    path.join(SHORT_BUILD_ROOT, "apps", "mobile", "android"),
    "/XF",
    MIRROR_MARKER,
    ...rootEnvFiles.map((name) => path.join(REPO_ROOT, name)),
  ]);
  if (status >= 8) fail(`Could not copy the sources to ${SHORT_BUILD_ROOT}.\n${stdout}`);
}

function installApk(adb, serial, apk) {
  if (!existsSync(apk)) fail(`Debug APK not found: ${apk}`);
  console.log(`[android] Installing on ${serial} with adb install -r…`);
  const { status, stdout, stderr } = run(adb, ["-s", serial, "install", "-r", apk]);
  const output = `${stdout}\n${stderr}`;
  if (status !== 0 || !/\bSuccess\b/.test(stdout)) {
    const signing = /INSTALL_FAILED_UPDATE_INCOMPATIBLE|signatures do not match/i.test(output);
    fail(
      `APK installation failed.\n${stderr || stdout}\n` +
        (signing
          ? "The installed app was signed with a different key. This script will not uninstall it, because that would delete local surveys. Use the matching debug keystore or a separate emulator."
          : "No app data was removed. Check device storage and USB debugging, then retry."),
    );
  }
}

function buildFromShortPath(adb, serial, root) {
  console.log(`[android] Windows limits native builds to paths of 260 characters. Building in ${SHORT_BUILD_ROOT}.`);
  mirrorRepository();
  const env = {
    ...androidEnv(serial, root),
    pnpm_config_node_linker: "hoisted",
    pnpm_config_confirm_modules_purge: "false",
  };
  const mobile = path.join(SHORT_BUILD_ROOT, "apps", "mobile");
  runStep("pnpm", ["install", "--frozen-lockfile", "--filter", "mobile..."], SHORT_BUILD_ROOT, env);
  runStep("pnpm", ["exec", "expo", "prebuild", "--platform", "android", "--clean", "--no-install"], mobile, {
    ...env,
    CI: "1",
  });

  const android = path.join(mobile, "android");
  const abi = run(adb, ["-s", serial, "shell", "getprop", "ro.product.cpu.abi"]).stdout.trim();
  runStep(
    path.join(android, "gradlew.bat"),
    ["app:assembleDebug", "-x", "lint", "-x", "test", "--configure-on-demand", "--build-cache", `-PreactNativeArchitectures=${abi}`],
    android,
    { ...env, NODE_ENV: "development" },
  );
  installApk(adb, serial, path.join(android, "app", "build", "outputs", "apk", "debug", "app-debug.apk"));
}

function buildNative(adb, serial, root, packageName) {
  if (process.platform === "win32") {
    buildFromShortPath(adb, serial, root);
    return;
  }
  assertNativeProjectMatches(packageName);
  const env = androidEnv(serial, root);
  if (!existsSync(path.join(MOBILE_ROOT, "android"))) {
    runStep("pnpm", ["exec", "expo", "prebuild", "--platform", "android", "--no-install"], MOBILE_ROOT, {
      ...env,
      CI: "1",
    });
  }
  const android = path.join(MOBILE_ROOT, "android");
  const abi = run(adb, ["-s", serial, "shell", "getprop", "ro.product.cpu.abi"]).stdout.trim();
  runStep(
    path.join(android, "gradlew"),
    ["app:assembleDebug", "-x", "lint", "-x", "test", "--configure-on-demand", "--build-cache", `-PreactNativeArchitectures=${abi}`],
    android,
    { ...env, NODE_ENV: "development" },
  );
  installApk(adb, serial, path.join(android, "app", "build", "outputs", "apk", "debug", "app-debug.apk"));
}

async function waitForOurMetro() {
  const deadline = Date.now() + METRO_READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if ((await metroOwner()) === "ours") return;
    await sleep(500);
  }
  fail(`Metro did not become ready on port ${METRO_PORT}.`);
}

function startMetro(serial, root) {
  const args = ["start", "--dev-client", "--port", String(METRO_PORT)];
  if (isEmulatorSerial(serial)) args.push("--localhost");
  console.log(`[android] expo ${args.join(" ")} (ANDROID_SERIAL=${serial})`);
  return spawnPackageBin("expo", args, {
    cwd: MOBILE_ROOT,
    from: MOBILE_ROOT,
    stdio: ["ignore", "inherit", "inherit"],
    env: guardedMetroEnv(androidEnv(serial, root)),
  });
}

const ensureOnly = process.argv.includes("--ensure-only");
const existingMetroOnly = process.argv.includes("--existing-metro");
const forceRebuild = wantsForcedRebuild(process.argv);
const tools = requireSdk();

if (existingMetroOnly) await waitForOurMetro();
else if (!ensureOnly) await assertMetroPortAvailable();
const serial = await ensureAndroidDevice(tools);
await waitForUnlock(tools.adb, serial);

const app = readAppIdentity();
const fingerprint = nativeFingerprint({ mobileRoot: MOBILE_ROOT, repoRoot: REPO_ROOT });
const stampPath = developmentClientStampPath(MOBILE_ROOT, serial);
let client = inspectInstalledClient(tools.adb, serial, app, stampPath, fingerprint, { force: forceRebuild });

if (client.rebuild) {
  requireJdk17();
  console.log(
    client.installed
      ? `[android] Rebuilding ${app.packageName}…`
      : `[android] ${app.packageName} is not installed on ${serial}. Building and installing it…`,
  );
  buildNative(tools.adb, serial, tools.root, app.packageName);
  client = inspectInstalledClient(tools.adb, serial, app, stampPath, fingerprint, { force: false });
}

if (!client.installed || !client.intentOk || !client.versionsMatch) {
  fail(
    `Installed APK cannot handle ${app.scheme}://expo-development-client/ or ${clerkCallbackUri()}, ` +
      "or its version does not match this project. Rebuild with pnpm mobile:android --rebuild. Metro has not been started.",
  );
}

writeStamp(stampPath, {
  fingerprint,
  versionName: client.versions.versionName ?? app.versionName,
  versionCode: client.versions.versionCode ?? app.versionCode,
});
console.log(`[android] Native development-client intents verified on ${serial}`);

prepareMetro(tools.adb, serial);

if (ensureOnly) {
  const owner = await metroOwner();
  if (owner === "ours" && isEmulatorSerial(serial)) openDevelopmentClient(tools.adb, serial, app);
  console.log(`[android] Device ready (${serial}). Development client installed and unlocked.`);
  process.exit(0);
}

const owner = await assertMetroPortAvailable();
if (owner === "ours") {
  openDevelopmentClient(tools.adb, serial, app);
  console.log(`[android] Metro already runs on port ${METRO_PORT}. Its logs appear in the terminal where Expo runs.`);
  process.exit(0);
}

if (existingMetroOnly) fail("The existing Metro server stopped. Start pnpm dev again, then retry Android.");

const metro = startMetro(serial, tools.root);
metro.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
await waitForOurMetro();
openDevelopmentClient(tools.adb, serial, app);
