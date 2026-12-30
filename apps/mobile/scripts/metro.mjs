/** Start Metro with a guarded Android launcher. Never let Expo's raw "a" shortcut
 * race the device boot/unlock or development-client installation.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { emitKeypressEvents } from "node:readline";
import { killProcessTree, spawnPackageBin, spawnProcess } from "./run-process.mjs";
import { resolveSdkRoot, sdkExecutable } from "./android-sdk.mjs";
import { createAndroidLaunchController, guardedMetroEnv, metroLaunchOptions } from "./metro-policy.mjs";

const mobileRoot = path.resolve(import.meta.dirname, "..");
const sdk = resolveSdkRoot();
const hasAndroidSdk = Boolean(sdk && existsSync(path.join(sdk, "platform-tools", sdkExecutable("adb"))));
let options;
try {
  options = metroLaunchOptions(process.argv.slice(2), { hasAndroidSdk });
} catch (error) {
  console.error("[mobile]", error.message);
  process.exit(1);
}
const env = { ...process.env, EXPO_METRO_PORT: options.port };
const android = createAndroidLaunchController({
  spawn: () => spawnProcess(process.execPath, [path.join(import.meta.dirname, "android.mjs"), "--existing-metro"], {
    cwd: mobileRoot,
    stdio: ["ignore", "inherit", "inherit"],
    env,
  }),
  onBusy: () => console.log("[mobile] Android preparation is already running; please wait."),
  onFailure: (message) => {
    console.warn(`[mobile] Android preparation failed (${message}). Metro is still running. Fix the error above and retry with pnpm mobile:android.`);
  },
});

console.log("[mobile] Metro uses the guarded Android launcher. On Windows, Android starts automatically when the SDK is installed.");
const child = spawnPackageBin("expo", options.args, {
  cwd: mobileRoot,
  from: mobileRoot,
  // Expo CLI 57 checks CI and stdout.isTTY before installing its key bindings.
  // Keep stdin disconnected too, so no raw Android launch can bypass our guard.
  stdio: ["ignore", "inherit", "inherit"],
  env: guardedMetroEnv(env),
});

let keyboardEnabled = false;
const cleanupKeyboard = () => {
  if (keyboardEnabled) {
    process.stdin.off("keypress", onKey);
    process.stdin.setRawMode(false);
    process.stdin.pause();
    keyboardEnabled = false;
  }
};
function onKey(_str, key) {
  if (key?.ctrl && key.name === "c") {
    cleanupKeyboard();
    killProcessTree(android.active, "SIGINT");
    killProcessTree(child, "SIGINT");
  } else if (key?.name === "a" && !key.ctrl && !key.meta) {
    android.launch();
  }
}
if (process.stdin.isTTY && typeof process.stdin.setRawMode === "function") {
  emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdin.on("keypress", onKey);
  process.stdin.resume();
  keyboardEnabled = true;
  console.log("[mobile] Press a to safely open Android, or Ctrl+C to stop Metro.");
} else {
  console.log("[mobile] To open Android manually, run pnpm mobile:android in a second terminal.");
}

const stop = (code) => {
  cleanupKeyboard();
  // spawnProcess forwards signals and terminates the Windows process tree.
  if (android.active) killProcessTree(android.active, "SIGTERM");
  process.exit(code);
};
child.on("error", (error) => {
  console.error("[mobile] Metro failed to start:", error.message);
  stop(1);
});
child.on("exit", (code, signal) => stop(signal ? 1 : code ?? 0));
process.on("exit", cleanupKeyboard);

if (options.autoLaunch) android.launch();
