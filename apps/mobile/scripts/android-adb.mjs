/** Parse `adb devices` output into serial/state pairs. */
export function parseAdbDevices(stdout) {
  const devices = [];
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("List of devices")) continue;
    const [serial, state] = trimmed.split(/\s+/);
    if (!serial || !state) continue;
    devices.push({ serial, state });
  }
  return devices;
}

export function isEmulatorSerial(serial) {
  return serial.startsWith("emulator-");
}

/**
 * Direct Boot hides credential-encrypted apps until the first unlock after boot.
 * `RUNNING_UNLOCKED` is authoritative. `sys.user.0.ce_available` is only a fallback
 * when dumpsys does not report a user state.
 */
export function isUserUnlocked({ dumpsysUser, ceAvailable }) {
  const dump = dumpsysUser ?? "";
  if (/\bRUNNING_UNLOCKED\b/.test(dump)) return true;
  if (/\bRUNNING_LOCKED\b/.test(dump) || /\bRUNNING_UNLOCKING\b/.test(dump)) return false;
  return (ceAvailable ?? "").trim() === "true";
}

/** `cmd package resolve-activity --brief` prints `package/.Activity` on success. */
export function parseResolveActivity(stdout, packageName) {
  return stdout.split(/\r?\n/).some((line) => line.trim().startsWith(`${packageName}/`));
}

/** Read versionName/versionCode from `dumpsys package <id>`. */
export function parsePackageVersions(stdout) {
  const dump = stdout ?? "";
  const versionName = /^\s*versionName=(\S+)/m.exec(dump)?.[1] ?? null;
  const versionCodeRaw = /^\s*versionCode=(\d+)/m.exec(dump)?.[1];
  return {
    versionName,
    versionCode: versionCodeRaw ? Number.parseInt(versionCodeRaw, 10) : null,
  };
}

/**
 * Whether the device lock screen uses a PIN, pattern, or password.
 * Returns null when dumpsys does not report a credential type.
 */
export function hasLockCredential(dumpsysLockSettings) {
  const dump = dumpsysLockSettings ?? "";
  const type = /CredentialType:\s*([A-Za-z0-9_]+)/i.exec(dump)?.[1]?.toUpperCase();
  if (type) {
    return type !== "NONE" && type !== "NONE_OR_UNKNOWN" && type !== "SWIPE";
  }
  const quality = /(?:Password quality|mPasswordQuality|CredentialQuality):\s*(0x[0-9a-fA-F]+|\d+)/.exec(dump);
  if (quality) {
    const raw = quality[1];
    const value = raw.toLowerCase().startsWith("0x") ? Number.parseInt(raw, 16) : Number.parseInt(raw, 10);
    return value !== 0;
  }
  return null;
}

/** `locksettings get-disabled` prints true when the lock screen is off. */
export function lockscreenDisabled(stdout) {
  const value = (stdout ?? "").trim().toLowerCase();
  if (value === "true") return true;
  if (value === "false") return false;
  return null;
}
