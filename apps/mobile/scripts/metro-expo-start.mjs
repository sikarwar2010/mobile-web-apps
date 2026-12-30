/**
 * Expo CLI entry for metro.mjs.
 *
 * metro.mjs owns the real terminal and pipes keys to this process. A pipe has
 * no setRawMode, so Expo would disable `r`, `j`, `m`, and `c`. Provide a no-op
 * so those keys still reach Metro. `a` is intercepted before it gets here.
 */
import { createRequire } from "node:module";
import path from "node:path";

if (typeof process.stdin.setRawMode !== "function") {
  process.stdin.setRawMode = () => process.stdin;
}

const mobileRoot = path.resolve(import.meta.dirname, "..");
const require = createRequire(path.join(mobileRoot, "package.json"));
const expoRequire = createRequire(require.resolve("expo/package.json"));
expoRequire("@expo/cli");
