#!/usr/bin/env node
/**
 * Compute a stable Next.js deployment ID from web build inputs.
 * stdout is the ID only. Dokploy does not inject a Git SHA, and .dockerignore
 * excludes .git, so the image build hashes the pruned source instead.
 *
 * Allowed Next.js characters: alphanumeric, hyphen, underscore.
 */
import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const SKIP_DIRS = new Set(["node_modules", ".next", "dist", "coverage", ".turbo"])

function walk(root, files) {
  if (!existsSync(root)) return
  const stat = statSync(root)
  if (stat.isFile()) {
    files.push(root)
    return
  }
  if (!stat.isDirectory()) return
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue
    walk(path.join(root, entry.name), files)
  }
}

export function computeWebDeploymentId(cwd = process.cwd()) {
  const override = String(process.env.NEXT_DEPLOYMENT_ID ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "")
  if (override) return override

  const files = []
  for (const relative of [
    "apps/web",
    "packages/ui",
    "packages/validation",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "apps/web/package.json",
  ]) {
    walk(path.join(cwd, relative), files)
  }
  files.sort()

  const hash = createHash("sha256")
  for (const file of files) {
    hash.update(path.relative(cwd, file).replaceAll("\\", "/"))
    hash.update("\0")
    hash.update(readFileSync(file))
    hash.update("\0")
  }
  return hash.digest("hex").slice(0, 20)
}

const isDirectRun = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isDirectRun) {
  process.stdout.write(computeWebDeploymentId())
}
