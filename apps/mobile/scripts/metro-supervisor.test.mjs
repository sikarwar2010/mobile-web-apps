import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

test("Metro remains running after a guarded Android failure; Expo never gets a raw launch flag", { timeout: 10000 }, async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "mobile-supervisor-"));
  const scripts = path.join(root, "scripts");
  const expo = path.join(root, "node_modules", "expo");
  mkdirSync(scripts, { recursive: true });
  mkdirSync(expo, { recursive: true });
  for (const file of ["metro.mjs", "metro-policy.mjs", "run-process.mjs", "android-sdk.mjs"]) {
    cpSync(path.join(import.meta.dirname, file), path.join(scripts, file));
  }
  writeFileSync(path.join(root, "package.json"), '{"name":"test-mobile"}');
  writeFileSync(path.join(expo, "package.json"), '{"name":"expo","bin":"cli.cjs"}');
  writeFileSync(path.join(expo, "cli.cjs"), 'console.log("MOCK_METRO " + JSON.stringify({ args: process.argv.slice(2), ci: process.env.CI, tty: !!process.stdin.isTTY })); setInterval(() => {}, 1000); setTimeout(() => process.exit(0), 3000);');
  writeFileSync(path.join(scripts, "android.mjs"), 'console.log("MOCK_ANDROID " + process.argv.slice(2).join(" ")); process.exit(9);');
  const child = spawn(process.execPath, [path.join(scripts, "metro.mjs"), "--android"], {
    cwd: root,
    env: { ...process.env, CI: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (data) => { output += data; });
  child.stderr.on("data", (data) => { output += data; });
  try {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline && (!output.includes("MOCK_METRO ") || !output.includes("Metro is still running"))) {
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    assert.match(output, /MOCK_ANDROID --existing-metro/);
    assert.match(output, /Metro is still running/);
    const metro = JSON.parse(output.match(/MOCK_METRO (\{[^\n]+\})/)?.[1] ?? "{}");
    assert.deepEqual(metro.args, ["start", "--dev-client", "--port", process.env.EXPO_METRO_PORT || "8081"]);
    assert.equal(metro.ci, "1");
    assert.equal(metro.tty, false);
    assert.equal(child.exitCode, null);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill("SIGTERM");
      await exited;
    }
    rmSync(root, { recursive: true, force: true });
  }
});
