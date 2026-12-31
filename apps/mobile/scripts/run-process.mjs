/**
 * Windows-safe process helper for mobile launch scripts.
 *
 * Never passes an argument array together with `shell: true` (Node DEP0190).
 * Node CLIs run through `process.execPath`. Windows `.bat`/`.cmd` files run
 * through `cmd.exe /d /s /c` with quoted arguments.
 */
import { spawn, spawnSync } from "node:child_process";
import { closeSync, existsSync, openSync, readSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const WINDOWS_CMD_META = /([()\][%!^"`<>&|;, *?])/g;
const JS_EXTENSIONS = new Set([".js", ".cjs", ".mjs"]);
const WINDOWS_BATCH_EXTENSIONS = new Set([".bat", ".cmd"]);

function isFile(filePath) {
  try {
    return existsSync(filePath) && statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function pathEntries(env) {
  return String(env.PATH ?? env.Path ?? "")
    .split(path.delimiter)
    .filter(Boolean);
}

function windowsExtensions(env, command) {
  if (path.extname(command)) return [""];
  const pathext = env.PATHEXT ?? env.Pathext ?? ".COM;.EXE;.BAT;.CMD";
  // Match Windows command lookup: PATHEXT first. Node's Corepack install also
  // ships an extensionless Unix `pnpm` shim that CreateProcess cannot run.
  return [...pathext.split(";").filter(Boolean), ""];
}

function candidatePaths(command, { cwd, env, platform }) {
  const hasSeparator = command.includes("/") || command.includes("\\") || (platform === "win32" && /^[A-Za-z]:/.test(command));
  const bases = [];
  if (path.isAbsolute(command) || hasSeparator) {
    bases.push(path.isAbsolute(command) ? command : path.resolve(cwd, command));
  } else {
    const dirs = pathEntries(env);
    if (platform === "win32") dirs.unshift(cwd);
    for (const dir of dirs) bases.push(path.join(dir, command));
  }

  const candidates = [];
  for (const base of bases) {
    if (platform === "win32") {
      for (const ext of windowsExtensions(env, base)) candidates.push(ext ? `${base}${ext}` : base);
    } else {
      candidates.push(base);
    }
  }
  return candidates;
}

/** Resolve `pnpm`, `gradlew.bat`, and other commands, including paths with spaces. */
export function resolveExecutable(command, { cwd = process.cwd(), env = process.env, platform = process.platform } = {}) {
  if (command === "node" || command === "node.exe") return process.execPath;
  for (const candidate of candidatePaths(command, { cwd, env, platform })) {
    if (isFile(candidate)) return candidate;
  }
  return command;
}

function readShebang(filePath) {
  let fd;
  try {
    fd = openSync(filePath, "r");
    const buffer = Buffer.alloc(128);
    const bytes = readSync(fd, buffer, 0, 128, 0);
    const start = buffer.subarray(0, bytes).toString("utf8");
    const match = /^#!\s*(.+)$/m.exec(start);
    return match?.[1] ?? "";
  } catch {
    return "";
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function isNodeCli(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (JS_EXTENSIONS.has(ext)) return true;
  return /\bnode(?:\.exe)?\b/i.test(readShebang(filePath));
}

function isWindowsBatch(filePath, platform) {
  return platform === "win32" && WINDOWS_BATCH_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

function escapeCmdCommand(command) {
  return String(command).replace(WINDOWS_CMD_META, "^$1");
}

function escapeCmdArgument(argument, doubleEscapeMetaChars) {
  let value = String(argument);
  value = value.replace(/(\\*)"/g, '$1$1\\"');
  value = value.replace(/(\\+)$/g, "$1$1");
  value = `"${value}"`;
  if (doubleEscapeMetaChars) value = value.replace(WINDOWS_CMD_META, "^$1");
  return value;
}

function windowsCmdSpec(filePath, args, options) {
  const env = options.env ?? process.env;
  const comspec = env.ComSpec || env.COMSPEC || process.env.ComSpec || process.env.COMSPEC || "cmd.exe";
  const commandLine = [escapeCmdCommand(path.normalize(filePath)), ...args.map((arg) => escapeCmdArgument(arg, true))].join(
    " ",
  );
  return {
    command: comspec,
    args: ["/d", "/s", "/c", `"${commandLine}"`],
    options: {
      ...options,
      shell: false,
      windowsVerbatimArguments: true,
    },
  };
}

function stripShell(options) {
  const next = { ...options };
  delete next.shell;
  delete next.from;
  delete next.binName;
  delete next.forwardSignals;
  delete next.platform;
  return next;
}

/**
 * Normalize a command so spawn/spawnSync never receive `shell: true` with args.
 * Node CLIs become `process.execPath` plus the JS entry. Windows batch files
 * become a quoted `cmd.exe` invocation.
 */
export function resolveSpawn(command, args = [], options = {}) {
  const cwd = options.cwd ?? process.cwd();
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const spawnOptions = stripShell(options);
  const resolved = resolveExecutable(command, { cwd, env, platform });

  if (resolved === process.execPath || isNodeCli(resolved)) {
    const nodeArgs = resolved === process.execPath ? args : [resolved, ...args];
    return {
      command: process.execPath,
      args: nodeArgs,
      options: { ...spawnOptions, shell: false },
    };
  }

  if (isWindowsBatch(resolved, platform)) {
    return windowsCmdSpec(resolved, args, spawnOptions);
  }

  return {
    command: resolved,
    args,
    options: { ...spawnOptions, shell: false },
  };
}

export function resolvePackageBin(packageName, binName = packageName, fromDir = process.cwd()) {
  const require = createRequire(path.join(fromDir, "package.json"));
  const packageJsonPath = require.resolve(`${packageName}/package.json`);
  const pkg = require(packageJsonPath);
  const binField = pkg.bin;
  let relative;
  if (typeof binField === "string") relative = binField;
  else if (binField && typeof binField === "object") relative = binField[binName] ?? Object.values(binField)[0];
  if (!relative) {
    throw new Error(`Package ${packageName} does not declare a "${binName}" binary.`);
  }
  return path.resolve(path.dirname(packageJsonPath), relative);
}

function killProcessTree(child, signal) {
  if (!child?.pid || child.exitCode != null || child.signalCode != null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/t"], {
      windowsHide: true,
      stdio: "ignore",
      shell: false,
    });
    return;
  }
  try {
    child.kill(signal);
  } catch {
    // Child already exited.
  }
}

function attachSignalForwarding(child) {
  const signals = process.platform === "win32" ? ["SIGINT", "SIGTERM"] : ["SIGINT", "SIGTERM", "SIGHUP"];
  const listeners = new Map();

  const detach = () => {
    for (const [signal, listener] of listeners) process.off(signal, listener);
    listeners.clear();
  };

  for (const signal of signals) {
    const listener = () => {
      killProcessTree(child, signal);
    };
    listeners.set(signal, listener);
    process.on(signal, listener);
  }

  child.once("exit", detach);
  child.once("error", detach);
}

export function spawnProcess(command, args = [], options = {}) {
  const { forwardSignals = true, ...rest } = options;
  const resolved = resolveSpawn(command, args, rest);
  const child = spawn(resolved.command, resolved.args, resolved.options);
  if (forwardSignals) attachSignalForwarding(child);
  return child;
}

export function spawnProcessSync(command, args = [], options = {}) {
  const resolved = resolveSpawn(command, args, options);
  return spawnSync(resolved.command, resolved.args, resolved.options);
}

/** Spawn a package CLI such as `expo/bin/cli` with the current Node binary. */
export function spawnPackageBin(packageName, args = [], options = {}) {
  const fromDir = options.from ?? options.cwd ?? process.cwd();
  const entry = resolvePackageBin(packageName, options.binName ?? packageName, fromDir);
  return spawnProcess(process.execPath, [entry, ...args], options);
}

export function spawnPackageBinSync(packageName, args = [], options = {}) {
  const fromDir = options.from ?? options.cwd ?? process.cwd();
  const entry = resolvePackageBin(packageName, options.binName ?? packageName, fromDir);
  return spawnProcessSync(process.execPath, [entry, ...args], options);
}
