/**
 * Start a single Metro owned by this project.
 *
 * Android launch is owned by scripts/android.mjs so the development client is
 * installed, the device is unlocked, and the intent is verified before anything
 * tries to open exp+mobile://. Pressing `a` runs that same verified path.
 */
import path from "node:path";
import { MOBILE_ROOT } from "./android-paths.mjs";
import {
  metroExpoStartArgs,
  metroPackagerEnv,
  metroPort,
  metroPortBusyMessage,
  metroStdinAction,
  probeMetroOwner,
} from "./android-metro.mjs";
import { spawnProcess } from "./run-process.mjs";

const METRO_READY_TIMEOUT_MS = 120_000;
const REUSE_POLL_MS = 2_000;
const extraArgs = process.argv.slice(2);
const port = metroPort(process.env, extraArgs);
const expoStart = path.join(import.meta.dirname, "metro-expo-start.mjs");
const androidLaunch = path.join(import.meta.dirname, "android.mjs");

let metroChild = null;
let androidChild = null;
let ownsMetro = false;
let androidLaunchInFlight = false;
let shuttingDown = false;
let stdinOwned = false;

function log(message) {
  console.log(`[mobile] ${message}`);
}

function fail(message) {
  restoreStdin();
  console.error(`[mobile] ${message}`);
  process.exit(1);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function currentOwner() {
  return probeMetroOwner({ port, mobileRoot: MOBILE_ROOT });
}

function restoreStdin() {
  if (!stdinOwned) return;
  stdinOwned = false;
  if (process.stdin.isTTY && typeof process.stdin.setRawMode === "function") {
    try {
      process.stdin.setRawMode(false);
    } catch {
      // Terminal already closed.
    }
  }
  process.stdin.pause();
}

function writeToMetro(chunk) {
  if (!metroChild?.stdin || metroChild.stdin.destroyed) return;
  metroChild.stdin.write(chunk);
}

async function launchAndroidFromMetro() {
  if (androidLaunchInFlight) {
    log("Android launch is already running.");
    return;
  }
  androidLaunchInFlight = true;
  log("Opening Android through the verified development-client path…");
  try {
    const code = await new Promise((resolve) => {
      const child = spawnProcess(process.execPath, [androidLaunch, "--ensure-only"], {
        cwd: MOBILE_ROOT,
        stdio: "inherit",
        env: { ...process.env, EXPO_METRO_PORT: String(port) },
        forwardSignals: false,
      });
      androidChild = child;
      child.on("error", (error) => {
        androidChild = null;
        console.error(`[mobile] Android launch failed: ${error instanceof Error ? error.message : error}`);
        resolve(1);
      });
      child.on("exit", (exitCode, signal) => {
        androidChild = null;
        if (signal) {
          resolve(1);
          return;
        }
        resolve(exitCode ?? 1);
      });
    });
    if (code !== 0) {
      console.error("[mobile] Android launch failed. Metro is still running.");
    }
  } finally {
    androidLaunchInFlight = false;
  }
}

function handleStdinChunk(chunk) {
  const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
  for (const key of text) {
    const action = metroStdinAction(key);
    if (action === "android") {
      void launchAndroidFromMetro();
      continue;
    }
    if (action === "interrupt") {
      void shutdown(key === "\u0004" ? "SIGTERM" : "SIGINT");
      if (ownsMetro) writeToMetro(key);
      continue;
    }
    if (ownsMetro) writeToMetro(key);
  }
}

function ownStdin() {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== "function") {
    log("Keyboard commands need an interactive terminal. Use pnpm mobile:android to open the development client.");
    return;
  }
  stdinOwned = true;
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", handleStdinChunk);
}

async function waitForOurMetro() {
  const deadline = Date.now() + METRO_READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if ((await currentOwner()) === "ours") return;
    await sleep(500);
  }
  if (metroChild && metroChild.exitCode == null && metroChild.signalCode == null) {
    metroChild.kill("SIGTERM");
  }
  fail(`Metro did not become ready on port ${port}.`);
}

function startOwnedMetro() {
  const args = metroExpoStartArgs(extraArgs, port);
  log(`Starting Metro on port ${port}. Press a to open Android after the device is ready.`);
  metroChild = spawnProcess(process.execPath, [expoStart, ...args], {
    cwd: MOBILE_ROOT,
    stdio: ["pipe", "inherit", "inherit"],
    env: metroPackagerEnv(process.env),
  });
  ownsMetro = true;
  metroChild.on("exit", (code, signal) => {
    metroChild = null;
    ownsMetro = false;
    restoreStdin();
    if (shuttingDown) {
      process.exit(code ?? 0);
      return;
    }
    if (signal) {
      process.kill(process.pid, signal);
      return;
    }
    process.exit(code ?? 0);
  });
}

async function reuseOwnedMetro() {
  log(
    `Reusing this project's Metro on port ${port}. Press a to open Android after the device is ready. ` +
      "Expo shortcuts such as r, j, m, and c belong in the terminal that started Metro.",
  );
  while (!shuttingDown) {
    const owner = await currentOwner();
    if (owner === "ours") {
      await sleep(REUSE_POLL_MS);
      continue;
    }
    if (owner === "free") {
      log("The previous Metro stopped. Starting this project's Metro again.");
      startOwnedMetro();
      await waitForOurMetro();
      return;
    }
    fail(metroPortBusyMessage(port, owner));
  }
}

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  restoreStdin();
  if (androidChild && androidChild.exitCode == null && androidChild.signalCode == null) {
    androidChild.kill(signal);
  }
  if (ownsMetro && metroChild && metroChild.exitCode == null && metroChild.signalCode == null) {
    metroChild.kill(signal);
    return;
  }
  process.exit(0);
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

const owner = await currentOwner();
if (owner === "foreign" || owner === "busy") {
  fail(metroPortBusyMessage(port, owner));
}

ownStdin();

if (owner === "ours") {
  await reuseOwnedMetro();
} else {
  startOwnedMetro();
  await waitForOurMetro();
}
