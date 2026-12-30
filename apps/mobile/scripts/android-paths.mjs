/** Folders shared by the Android build and cleanup scripts. */
import path from "node:path";

export const MOBILE_ROOT = path.resolve(import.meta.dirname, "..");
export const REPO_ROOT = path.resolve(MOBILE_ROOT, "../..");

/** On Windows the native build runs in a copy of the repository in this folder. Metro always runs from the repository. */
export const SHORT_BUILD_ROOT = path.resolve(process.env.ANDROID_BUILD_ROOT?.trim() || "C:\\mwa");
