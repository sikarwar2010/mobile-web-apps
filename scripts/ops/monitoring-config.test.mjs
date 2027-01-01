import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const read = (file) => fs.readFileSync(path.join(root, file), "utf8")
const dashboardDir = "deploy/observability/grafana/dashboards"
const dashboards = fs
  .readdirSync(path.join(root, dashboardDir))
  .map((name) => JSON.parse(read(`${dashboardDir}/${name}`)))

const registries = [
  "apps/api/src/metrics/metrics.registry.ts",
  "apps/api/src/metrics/dependency-metrics.service.ts",
  "apps/worker/src/metrics/metrics.registry.ts",
].map(read)
const published = new Set(
  registries.flatMap((source) => [...source.matchAll(/name(?::| =) "([a-z_]+)"/g)].map((match) => match[1]))
)
const recorded = new Set(
  [...read("deploy/observability/rules/recording.yml").matchAll(/record: (\S+)/g)].map((m) => m[1])
)

/** Metric names in a PromQL expression: words followed by a selector, a range, or nothing that makes them a function. */
function metricsIn(expression) {
  const text = expression
    .replace(/"[^"]*"/g, '""')
    .replace(/\b(by|without|on|ignoring)\s*\([^)]*\)/g, "")
    .replace(/\{[^}]*\}/g, "")
    .replace(/\[[^\]]*\]/g, "")
  return [...text.matchAll(/(?<![$\w:])[a-z][A-Za-z0-9_]*(?::[a-z0-9_:]+)?(?!\w|:|\s*\()/g)]
    .map((match) => match[0])
    .filter((name) => name.includes("_") && !name.startsWith("histogram_"))
}

function isKnown(name) {
  if (recorded.has(name) || name.startsWith("node_")) return true
  if (/^(api|worker)_(process|nodejs)_/.test(name)) return true
  return published.has(name) || published.has(name.replace(/_(bucket|sum|count)$/, ""))
}

const queries = [
  ...dashboards.flatMap((board) =>
    board.panels.flatMap((panel) =>
      (panel.targets ?? []).map((target) => [`${board.title} / ${panel.title}`, target.expr])
    )
  ),
  ...[...read("deploy/observability/rules/alerts.yml").matchAll(/alert: (\S+)\n\s+expr: (.+)/g)].map((m) => [
    m[1],
    m[2],
  ]),
]

describe("monitoring configuration", () => {
  it("asks only for metrics that the services publish", () => {
    assert.ok(queries.length > 60)
    for (const [where, expression] of queries) {
      const names = metricsIn(expression)
      assert.ok(names.length > 0 || /\bup\b/.test(expression), `${where}: no metric found`)
      for (const [, range] of expression.matchAll(/\[([^\]]*)\]/g)) {
        assert.match(range, /^(\$__rate_interval|\$__range|\d+[smhd])$/, `${where}: invalid range ${range}`)
      }
      for (const name of names) assert.ok(isKnown(name), `${where}: unknown metric ${name}`)
    }
  })

  it("adds up the buckets of all replicas before it computes a percentile", () => {
    for (const [where, expression] of queries) {
      assert.doesNotMatch(expression, /avg[^(]*\(\s*histogram_quantile/, where)
      if (expression.includes("histogram_quantile")) {
        assert.match(expression, /histogram_quantile\([\d.]+, sum by \([^)]*\ble\b/, where)
      }
    }
  })

  it("keeps Prometheus and Grafana off the public internet", () => {
    const compose = read("docker-compose.dokploy.yml").replaceAll("\r\n", "\n")
    for (const service of ["prometheus", "grafana", "node-exporter"]) {
      const block = compose.split(`\n  ${service}:\n`)[1]?.split(/\n {2}[a-z-]+:\n|\nnetworks:\n/)[0]
      assert.ok(block, `${service} is missing`)
      assert.match(block, /profiles: \["monitoring"\]/)
      assert.doesNotMatch(block, /traefik|dokploy-network/)
      for (const port of block.matchAll(/^ {6}- "([^"]+:\d+)"$/gm)) assert.match(port[1], /^127\.0\.0\.1:/)
    }
    assert.match(compose, /GF_AUTH_ANONYMOUS_ENABLED: "false"/)
  })
})
