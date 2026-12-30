import net from "node:net";
import path from "node:path";

export const API_PORT = 4000;
export const DEFAULT_METRO_PORT = 8081;
const METRO_STATUS_TIMEOUT_MS = 10_000;

function parsePort(value) {
  const port = Number.parseInt(String(value ?? ""), 10);
  return Number.isInteger(port) && port > 0 && port <= 65535 ? port : null;
}

/** CLI `--port` / `-p` wins over EXPO_METRO_PORT so probe, Expo, and Android agree. */
export function metroCliPort(argv = []) {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--port" || arg === "-p") {
      const parsed = parsePort(argv[index + 1]);
      if (parsed) return parsed;
      continue;
    }
    if (typeof arg === "string" && arg.startsWith("--port=")) {
      const parsed = parsePort(arg.slice("--port=".length));
      if (parsed) return parsed;
    }
    if (typeof arg === "string" && arg.startsWith("-p=") && arg.length > 3) {
      const parsed = parsePort(arg.slice(3));
      if (parsed) return parsed;
    }
  }
  return null;
}

export function metroPort(env = process.env, argv = []) {
  return metroCliPort(argv) ?? parsePort(env.EXPO_METRO_PORT) ?? DEFAULT_METRO_PORT;
}

function isPortFlag(arg) {
  return arg === "--port" || arg === "-p" || arg.startsWith("--port=") || arg.startsWith("-p=");
}

export function metroPortBusyMessage(port, owner) {
  return (
    `Port ${port} is used by ${owner === "busy" ? "a program that does not answer, probably a busy Metro" : "another program or project"}. ` +
    "Stop it, or set EXPO_METRO_PORT to a free port, then retry."
  );
}

/** Drop Expo flags that would open Android before the verified client path. */
export function metroExpoStartArgs(extraArgs, port) {
  const filtered = [];
  for (let index = 0; index < extraArgs.length; index += 1) {
    const arg = extraArgs[index];
    if (arg === "--android" || arg === "-a" || arg.startsWith("--android=")) continue;
    if (arg === "--port" || arg === "-p") {
      index += 1;
      continue;
    }
    if (isPortFlag(arg)) continue;
    filtered.push(arg);
  }

  const args = ["start"];
  if (!filtered.includes("--dev-client") && !filtered.includes("-d")) args.push("--dev-client");
  args.push("--port", String(port));
  args.push(...filtered);
  return args;
}

export function metroStdinAction(key) {
  if (key === "a" || key === "A") return "android";
  if (key === "\u0003" || key === "\u0004") return "interrupt";
  return "forward";
}

/** Emulators reach Metro through adb reverse. Physical devices keep Expo LAN selection. */
export function metroPackagerEnv(env = process.env) {
  const serial = env.ANDROID_SERIAL?.trim() ?? "";
  if (!serial.startsWith("emulator-")) return { ...env };
  return {
    ...env,
    REACT_NATIVE_PACKAGER_HOSTNAME: env.REACT_NATIVE_PACKAGER_HOSTNAME?.trim() || "localhost",
  };
}

export function metroPackagerUrl({ emulator, metroPort, lanHost }) {
  if (emulator) return `http://localhost:${metroPort}`;
  const host = lanHost?.trim();
  if (!host) {
    throw new Error("A physical Android device needs a LAN Metro host. Connect the phone and the computer to the same network.");
  }
  return `http://${host}:${metroPort}`;
}

export function reversePorts(metroPort) {
  return {
    metro: [metroPort, 8082, 19000, 19001],
    api: API_PORT,
  };
}

export function classifyMetroOwner({ reachable, projectRoot, mobileRoot }) {
  if (!reachable) return "free";
  if (projectRoot && path.relative(mobileRoot, projectRoot) === "") return "ours";
  return "foreign";
}

function connectionRefused(error) {
  const cause = error instanceof Error ? error.cause : undefined;
  const code =
    (cause && typeof cause === "object" && "code" in cause && cause.code) ||
    (error && typeof error === "object" && "code" in error && error.code);
  return code === "ECONNREFUSED" || code === "EHOSTUNREACH" || code === "ENETUNREACH";
}

function timedOut(error) {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}

function portAcceptsConnections(port, host, timeoutMs) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    const finish = (listening) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(listening);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(true));
    socket.once("error", () => finish(false));
  });
}

/**
 * Probe Metro on 8081 (or EXPO_METRO_PORT).
 * Reuse only this project's bundler. A hung listener is "busy", not a free port.
 */
export async function probeMetroOwner({
  port = metroPort(),
  mobileRoot,
  fetchImpl = fetch,
  timeoutMs = METRO_STATUS_TIMEOUT_MS,
} = {}) {
  const hosts = ["127.0.0.1", "localhost"];
  let listening = false;
  for (const host of hosts) {
    if (await portAcceptsConnections(port, host, Math.min(timeoutMs, 1_000))) {
      listening = true;
      break;
    }
  }
  if (!listening) return "free";

  for (const host of hosts) {
    try {
      const response = await fetchImpl(`http://${host}:${port}/status`, { signal: AbortSignal.timeout(timeoutMs) });
      const projectRoot = decodeURI(response.headers.get("X-React-Native-Project-Root") ?? "");
      return classifyMetroOwner({ reachable: true, projectRoot, mobileRoot });
    } catch (error) {
      if (connectionRefused(error)) continue;
      if (timedOut(error)) return "busy";
    }
  }
  return "busy";
}

/** Prefer a non-internal IPv4 address that is not a Docker, WSL, or VPN adapter. */
export function pickLanHost(interfaces) {
  const skipped = /virtual|vethernet|hyper-v|docker|wsl|vpn|tun|tap|vbox|vmware|loopback/i;
  for (const [name, addresses] of Object.entries(interfaces)) {
    if (skipped.test(name)) continue;
    for (const address of addresses ?? []) {
      if (address.family !== "IPv4" && address.family !== 4) continue;
      if (address.internal) continue;
      if (address.address.startsWith("169.254.")) continue;
      return address.address;
    }
  }
  return "";
}
