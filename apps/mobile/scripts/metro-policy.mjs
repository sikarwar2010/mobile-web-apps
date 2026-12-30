/** Expo's own Android shortcut bypasses Android's native-client and unlock checks.
 * Disable its interactive interface; the supervisor owns Android launch requests.
 */
export function guardedMetroEnv(env = process.env) {
  return { ...env, CI: "1" };
}

export function metroLaunchOptions(argv, { platform = process.platform, hasAndroidSdk = false, env = process.env } = {}) {
  const args = [];
  let androidRequested = false;
  let metroOnly = false;
  let otherPlatform = false;
  let port = env.EXPO_METRO_PORT || "8081";
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--android" || arg === "-a") androidRequested = true;
    else if (arg === "--metro-only") metroOnly = true;
    else if (arg === "--port" || arg === "-p") port = argv[++i];
    else if (arg.startsWith("--port=") || arg.startsWith("-p=")) port = arg.split("=")[1];
    else if (/^--(?:android|go|scheme)=/.test(arg) || /^-[ag]=/.test(arg) || arg === "--go" || arg === "-g" || arg === "--scheme") {
      throw new Error("Use the project's native development client and its configured URL scheme.");
    } else {
      if (/^-[A-Za-z]{2,}$/.test(arg)) throw new Error("Pass short Expo flags separately; use --android for a guarded launch.");
      if (["--ios", "-i", "--web", "-w", "--help", "-h"].includes(arg)) otherPlatform = true;
      if (arg !== "--") args.push(arg);
    }
  }
  if (!/^\d+$/.test(port ?? "") || Number(port) < 1 || Number(port) > 65535) {
    throw new Error("Metro port must be an integer from 1 to 65535.");
  }
  if (metroOnly && androidRequested) throw new Error("Choose either --metro-only or --android.");
  return {
    args: ["start", "--dev-client", "--port", String(Number(port)), ...args],
    port: String(Number(port)),
    autoLaunch: !metroOnly && (androidRequested || (platform === "win32" && hasAndroidSdk && !otherPlatform && !/^(1|true)$/i.test(env.CI ?? ""))),
  };
}

/** Only one Android preparation per Metro session. Failures must not terminate Metro. */
export function createAndroidLaunchController({ spawn, onFailure, onBusy = () => {} }) {
  let active = null;
  return {
    launch() {
      if (active) {
        onBusy();
        return false;
      }
      try {
        const child = spawn();
        active = child;
        child.once("error", (error) => {
          if (active === child) {
            active = null;
            onFailure(error.message);
          }
        });
        child.once("exit", (code, signal) => {
          if (active === child) {
            active = null;
            if (code !== 0 || signal) onFailure(signal || `exit ${code}`);
          }
        });
        return true;
      } catch (error) {
        onFailure(error.message);
        return false;
      }
    },
    get active() { return active; },
  };
}
