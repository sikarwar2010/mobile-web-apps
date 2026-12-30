/** Build and open the iOS development build. Xcode exists only on macOS, so other systems get the EAS command. */
import { spawnSync } from "node:child_process";
import path from "node:path";

if (process.platform !== "darwin") {
  console.error(
    "[ios] A local iOS build needs macOS with Xcode. From this computer, build in the cloud instead:\n" +
    "  cd apps/mobile\n" +
    "  pnpm dlx eas-cli build --profile development --platform ios\n" +
    "Install the finished build on a registered iPhone, then run: pnpm dev:mobile",
  );
  process.exit(1);
}

const result = spawnSync("pnpm", ["exec", "expo", "run:ios", ...process.argv.slice(2)], {
  cwd: path.resolve(import.meta.dirname, ".."),
  stdio: "inherit",
});
process.exit(result.status ?? 1);
