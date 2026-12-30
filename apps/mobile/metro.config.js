const path = require("node:path")
const { getDefaultConfig } = require("expo/metro-config")

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname)

/**
 * `@clerk/expo` (Core 3) requires Node package exports so Metro can resolve
 * subpaths like `@clerk/react/internal` and `@clerk/react/errors`.
 * Do not set `unstable_enablePackageExports = false` — that was a workaround
 * for the deprecated `@clerk/clerk-expo` package and breaks the current SDK.
 */
config.resolver.unstable_enablePackageExports = true

/**
 * Expo watches every workspace package. The app never imports the server apps or native build output, but on Windows
 * Metro rescans its whole file list for each deleted folder, so an API, web or native build next to a running Metro
 * made it stop answering for many minutes.
 */
const appsFolder = path
  .resolve(__dirname, "..")
  .split(path.sep)
  .map((segment) => segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  .join("[\\\\/]")
config.resolver.blockList = [
  ...[config.resolver.blockList ?? []].flat(),
  new RegExp(`^${appsFolder}[\\\\/](?:api|web|worker)(?:[\\\\/]|$)`),
  /[\\/]android[\\/](?:build|\.cxx)(?:[\\/]|$)/,
]

module.exports = config
