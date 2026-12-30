/**
 * Windows build tools (CreateProcess, CMake, Ninja) fail on paths of 260 characters and more, even with long paths
 * enabled. In pnpm's nested node_modules layout the C++ build of Reanimated alone needs about 310 characters below
 * the repository root, so no Windows checkout is short enough. scripts/android.mjs therefore compiles a copy of the
 * repository that has a short root and pnpm's flat layout.
 */
module.exports = {
  /** Present only in a folder that android.mjs created, so nothing else is ever built, overwritten or deleted. */
  MIRROR_MARKER: ".survey-mobile-build-mirror",
  /** The longest generated path is about 247 characters below the root of the copy (242 on x86_64). */
  MAX_BUILD_ROOT_LENGTH: 12,
}
