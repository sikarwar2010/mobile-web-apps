const { withSettingsGradle } = require("expo/config-plugins")
const { MIRROR_MARKER } = require("./windows-build-mirror")

const TAG = "// @generated windows-path-guard"

/**
 * `expo run:android` and Android Studio do not know about the build folder of scripts/android.mjs. On Windows they
 * fail minutes later with "[CXX1428] ... prefab_command.bat ... error=2", which does not mention the path length.
 * This stops such a build at once and names the command that works. Other systems are unaffected.
 */
const guard = `
${TAG}
if (System.getProperty('os.name').startsWith('Windows') && !new File(rootDir, '../../../${MIRROR_MARKER}').exists()) {
  throw new GradleException(
    "Windows cannot build the native app in this folder, because the build needs paths longer than 260 characters.\\n" +
    "Run 'pnpm mobile:android:build' from the repository root. It builds in a short folder."
  )
}
`

module.exports = function withWindowsPathGuard(config) {
  return withSettingsGradle(config, (mod) => {
    if (!mod.modResults.contents.includes(TAG)) {
      mod.modResults.contents = `${mod.modResults.contents.trimEnd()}\n${guard}`
    }
    return mod
  })
}
