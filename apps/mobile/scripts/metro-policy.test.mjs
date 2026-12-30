import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { createAndroidLaunchController, guardedMetroEnv, metroLaunchOptions } from "./metro-policy.mjs";

test("Windows default startup automatically requests Android when SDK is present", () => {
  const options = metroLaunchOptions([], { platform: "win32", hasAndroidSdk: true, env: {} });
  assert.equal(options.autoLaunch, true);
  assert.deepEqual(options.args, ["start", "--dev-client", "--port", "8081"]);
  assert.equal(guardedMetroEnv({ CI: "0" }).CI, "1");
});
test("explicit Android flags never reach raw Expo CLI and preserve Metro port", () => {
  for (const flag of ["-a", "--android"]) {
    const options = metroLaunchOptions([flag, "--port=8090", "--clear"], { platform: "linux", env: {} });
    assert.equal(options.autoLaunch, true);
    assert.equal(options.port, "8090");
    assert.deepEqual(options.args, ["start", "--dev-client", "--port", "8090", "--clear"]);
  }
});
test("Metro only, no SDK and macOS defaults do not boot Android", () => {
  assert.equal(metroLaunchOptions(["--metro-only"], { platform: "win32", hasAndroidSdk: true }).autoLaunch, false);
  assert.equal(metroLaunchOptions([], { platform: "win32", hasAndroidSdk: false }).autoLaunch, false);
  assert.equal(metroLaunchOptions([], { platform: "darwin", hasAndroidSdk: true }).autoLaunch, false);
  assert.equal(metroLaunchOptions([], { platform: "win32", hasAndroidSdk: true, env: { CI: "true" } }).autoLaunch, false);
});
test("invalid port and wrong native mode are rejected", () => {
  assert.throws(() => metroLaunchOptions(["--port", "abc"]), /port/);
  assert.throws(() => metroLaunchOptions(["--go"]), /native development client/);
  assert.throws(() => metroLaunchOptions(["-ac"]), /short Expo flags/);
  assert.throws(() => metroLaunchOptions(["--android=true"]), /native development client/);
  assert.throws(() => metroLaunchOptions(["--android", "--metro-only"]), /Choose either/);
});
test("duplicate Android requests are coalesced and a failed launch can be retried", () => {
  const children = [];
  const failures = [];
  const controller = createAndroidLaunchController({
    spawn() { const child = new EventEmitter(); children.push(child); return child; },
    onFailure: (message) => failures.push(message),
  });
  assert.equal(controller.launch(), true);
  assert.equal(controller.launch(), false);
  children[0].emit("exit", 1, null);
  assert.deepEqual(failures, ["exit 1"]);
  assert.equal(controller.active, null);
  assert.equal(controller.launch(), true);
  children[1].emit("exit", 0, null);
  assert.equal(controller.active, null);
  assert.deepEqual(failures, ["exit 1"]);
});
test("spawn errors are isolated and do not prevent a subsequent request", () => {
  const failures = [];
  let tries = 0;
  const controller = createAndroidLaunchController({
    spawn() { if (++tries === 1) throw new Error("SDK missing"); return new EventEmitter(); },
    onFailure: (message) => failures.push(message),
  });
  assert.equal(controller.launch(), false);
  assert.deepEqual(failures, ["SDK missing"]);
  assert.equal(controller.launch(), true);
});
