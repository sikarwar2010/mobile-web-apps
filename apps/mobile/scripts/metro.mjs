/**
 * Start Metro only. Android launch is owned by scripts/android.mjs so the
 * development client is installed, the device is unlocked, and the intent is verified
 * before anything tries to open exp+mobile://.
 */
import { spawn } from "node:child_process";
import path from "node:path";

const mobileRoot = path.resolve(import.meta.dirname, "..");
const extraArgs = process.argv.slice(2);

console.log(
  "[mobile] Metro only. After the Android emulator is unlocked, open the development build with:\n" +
    "         pnpm mobile:android\n" +
    "         Do not press \"a\" until that command reports the device is ready.",
);

const child = spawn("pnpm", ["exec", "expo", "start", "--dev-client", ...extraArgs], {
  cwd: mobileRoot,
  stdio: "inherit",
  shell: process.platform === "win32",
  env: process.env,
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
