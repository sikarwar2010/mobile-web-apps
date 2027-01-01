/**
 * Redacting secret scanner for pre-commit and CI.
 * Prints file, line, and rule id only. Never prints matched secret values.
 *
 * Usage:
 *   node ./scripts/ops/scan-secrets.mjs
 *   node ./scripts/ops/scan-secrets.mjs --staged
 *   node ./scripts/ops/scan-secrets.mjs --outgoing
 */
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const args = new Set(process.argv.slice(2))

const TEXT_EXT = new Set([
  ".cjs",
  ".css",
  ".env",
  ".example",
  ".html",
  ".js",
  ".json",
  ".jsx",
  ".md",
  ".mjs",
  ".prisma",
  ".properties",
  ".ps1",
  ".sh",
  ".sql",
  ".toml",
  ".ts",
  ".tsx",
  ".txt",
  ".yml",
  ".yaml",
])

const RULES = [
  { id: "stripe-or-clerk-secret", re: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g },
  { id: "stripe-webhook", re: /\bwhsec_[A-Za-z0-9]{16,}\b/g },
  { id: "clerk-live-publishable", re: /\bpk_live_[A-Za-z0-9+/=]{20,}\b/g },
  { id: "clerk-test-publishable-real", re: /\bpk_test_[A-Za-z0-9+/=]{24,}\b/g },
  { id: "google-api-key", re: /\bAIza[0-9A-Za-z_-]{20,}\b/g },
  { id: "github-token", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g },
  { id: "github-fine-grained", re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g },
  { id: "aws-access-key", re: /\bAKIA[0-9A-Z]{16}\b/g },
  { id: "private-key", re: /-----BEGIN (?:RSA |OPENSSH |EC |DSA )?PRIVATE KEY-----/g },
  { id: "expo-access-token", re: /\b(?:expo_[A-Za-z0-9]{20,}|EXPO_TOKEN\s*=\s*['"]?[A-Za-z0-9_-]{20,})/g },
  {
    id: "postgres-url-password",
    re: /\bpostgres(?:ql)?:\/\/([^:\s\/]+):([^@\s]+)@([^:\/\s]+)/g,
    ignore: (match) => {
      const parsed = /^postgres(?:ql)?:\/\/([^:\s\/]+):([^@\s]+)@([^:\/\s]+)/.exec(match)
      if (!parsed) return true
      const password = parsed[2]
      const host = parsed[3]
      if (/CHANGE_ME|REPLACE_ME|\$\{/.test(password)) return true
      if (password === "postgres" && /^(localhost|127\.0\.0\.1|host\.docker\.internal)$/.test(host)) {
        return true
      }
      return false
    },
  },
  {
    id: "redis-url-password",
    re: /\bredis:\/\/:([^@\s]+)@/g,
    ignore: (match) => /\$\{|CHANGE_ME|REPLACE_ME/.test(match),
  },
]

const PLACEHOLDER =
  /REPLACE_ME|CHANGE_ME|YOUR_|placeholder|example|pk_test_ci|sk_test_ci|pk_live_ci|sk_live_ci|pk_test_Y2kuY2xlcmsuYWNjb3VudHMuZGV2JA==|pk_live_Y2xlcmsuY2kuZXhhbXBsZS5jb20k|pk_live_ci_placeholder_value_16|sk_live_ci_placeholder_value_16|whsec_Y2ktd2ViaG9vay1zZWNyZXQtMzItYnl0ZXMh|local-only-change-in-production|ci-photo-access-secret|ci-metrics-token|ci-print-secret|ci-postgres-password|ci-redis-password|ci-minio/i

function isPlaceholderMatch(match, line) {
  return PLACEHOLDER.test(match) || PLACEHOLDER.test(line)
}

function shouldScanFile(filePath) {
  const base = path.basename(filePath)
  if (base === ".env" || base.startsWith(".env.")) return true
  const ext = path.extname(filePath).toLowerCase()
  if (TEXT_EXT.has(ext)) return true
  if (base.endsWith(".env.example") || base.endsWith(".example")) return true
  return false
}

function gitLines(gitArgs) {
  try {
    return execFileSync("git", gitArgs, { encoding: "utf8", cwd: ROOT })
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
  } catch {
    return []
  }
}

function listFiles() {
  if (args.has("--staged")) {
    return gitLines(["diff", "--cached", "--name-only", "--diff-filter=ACMR"]).map((rel) =>
      path.join(ROOT, rel),
    )
  }
  if (args.has("--outgoing")) {
    const upstream = gitLines(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"])[0]
    const range = upstream ? `${upstream}...HEAD` : "HEAD"
    const committed = gitLines(["diff", "--name-only", "--diff-filter=ACMR", range])
    const staged = gitLines(["diff", "--cached", "--name-only", "--diff-filter=ACMR"])
    const unstaged = gitLines(["diff", "--name-only", "--diff-filter=ACMR"])
    return [...new Set([...committed, ...staged, ...unstaged])].map((rel) => path.join(ROOT, rel))
  }
  const tracked = gitLines(["ls-files"])
  const untracked = gitLines(["ls-files", "--others", "--exclude-standard"])
  return [...new Set([...tracked, ...untracked])]
    .filter((rel) => shouldScanFile(rel))
    .map((rel) => path.join(ROOT, rel))
}

function scanFile(filePath) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return []
  if (!shouldScanFile(filePath)) return []
  let text
  try {
    text = fs.readFileSync(filePath, "utf8")
  } catch {
    return []
  }
  if (text.includes("\u0000")) return []
  const rel = path.relative(ROOT, filePath).split(path.sep).join("/")
  const hits = []
  const lines = text.split(/\r?\n/)
  lines.forEach((line, index) => {
    for (const rule of RULES) {
      rule.re.lastIndex = 0
      let match
      while ((match = rule.re.exec(line))) {
        if (isPlaceholderMatch(match[0], line)) continue
        if (typeof rule.ignore === "function" && rule.ignore(match[0])) continue
        hits.push({ file: rel, line: index + 1, rule: rule.id })
      }
    }
  })
  return hits
}

function scanGitHistory() {
  if (args.has("--staged") || args.has("--outgoing")) return []
  const hits = []
  const revs = gitLines(["rev-list", "--all"])
  for (const rev of revs) {
    const files = gitLines(["ls-tree", "-r", "--name-only", rev])
    for (const rel of files) {
      if (!shouldScanFile(rel)) continue
      let text
      try {
        text = execFileSync("git", ["show", `${rev}:${rel}`], {
          encoding: "utf8",
          cwd: ROOT,
          maxBuffer: 20_000_000,
        })
      } catch {
        continue
      }
      const lines = text.split(/\r?\n/)
      lines.forEach((line, index) => {
        for (const rule of RULES) {
          rule.re.lastIndex = 0
          let match
          while ((match = rule.re.exec(line))) {
            if (isPlaceholderMatch(match[0], line)) continue
            if (typeof rule.ignore === "function" && rule.ignore(match[0])) continue
            hits.push({ file: `${rev.slice(0, 12)}:${rel}`, line: index + 1, rule: rule.id })
          }
        }
      })
    }
  }
  return hits
}

const files = listFiles()
const findings = files.flatMap(scanFile)
if (args.has("--history")) findings.push(...scanGitHistory())

if (findings.length === 0) {
  console.log(`Secret scan passed (${files.length} files).`)
  process.exit(0)
}

console.error(`Secret scan failed: ${findings.length} finding(s). Values are redacted.`)
for (const finding of findings) {
  console.error(`  ${finding.file}:${finding.line}  ${finding.rule}`)
}
process.exit(1)
