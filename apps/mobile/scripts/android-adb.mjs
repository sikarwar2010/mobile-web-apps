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
