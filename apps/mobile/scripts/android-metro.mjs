import path from "node:path";

export const API_PORT = 4000;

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
