import test from "node:test";
import assert from "node:assert/strict";
import { resolvesDevClient, ensureDevClient, ANDROID_PACKAGE } from "./android-client.mjs";

test("intent must resolve to the project's Android package", () => {
  assert.equal(resolvesDevClient({ status: 0, stdout: "priority=0\n" + ANDROID_PACKAGE + "/.MainActivity\n" }), true);
  assert.equal(resolvesDevClient({ status: 0, stdout: "No activity found" }), false);
  assert.equal(resolvesDevClient({ status: 0, stdout: "host.exp.exponent/.MainActivity" }), false);
  assert.equal(resolvesDevClient({ status: 1, stdout: ANDROID_PACKAGE + "/.MainActivity" }), false);
});

function fixture({ installed = false, stamp = null, force = false, installResolves = true } = {}) {
  let builds = 0;
  let writes = 0;
  return {
    options: {
      canResolve: () => installed,
      fingerprint: () => "current",
      readStamp: () => stamp,
      force,
      buildAndInstall: () => { builds++; installed = installResolves; },
      writeStamp: (value) => { assert.equal(value, "current"); writes++; },
    },
    counts: () => [builds, writes],
  };
}

test("missing development client rebuilds then verifies", () => {
  const f = fixture();
  assert.equal(ensureDevClient(f.options), true);
  assert.deepEqual(f.counts(), [1, 1]);
});
test("matching installed development client skips native build", () => {
  const f = fixture({ installed: true, stamp: "current" });
  assert.equal(ensureDevClient(f.options), false);
  assert.deepEqual(f.counts(), [0, 0]);
});
test("changed native dependencies or a forced rebuild trigger installation", () => {
  for (const f of [fixture({ installed: true, stamp: "old" }), fixture({ installed: true, stamp: "current", force: true })]) {
    assert.equal(ensureDevClient(f.options), true);
    assert.deepEqual(f.counts(), [1, 1]);
  }
});
test("a rebuilt APK with no matching intent fails before Metro", () => {
  const f = fixture({ installResolves: false });
  assert.throws(() => ensureDevClient(f.options), /cannot handle/);
  assert.deepEqual(f.counts(), [1, 0]);
});
