import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const root = process.argv[2];
let analyzed = 0,
  high = 0,
  total = 0;
for (const name of readdirSync(root, { recursive: true }).filter((n) =>
  n.endsWith(".sarif"),
)) {
  for (const run of JSON.parse(readFileSync(join(root, name), "utf8")).runs) {
    if (!Array.isArray(run.results))
      throw Error("Missing static analysis results");
    analyzed++;
    const rules = [run.tool.driver, ...(run.tool.extensions || [])].flatMap(
      (p) => p.rules || [],
    );
    for (const result of run.results) {
      total++;
      const rule = rules.find((r) => r.id === result.ruleId);
      if (!rule) throw Error("Missing static analysis metadata");
      if (
        Number(rule.properties?.["security-severity"]) >= 7 ||
        result.level === "error"
      ) {
        high++;
        const loc = result.locations?.[0]?.physicalLocation;
        console.error(
          "Blocking result for " + rule.id,
          loc?.artifactLocation?.uri,
          loc?.region?.startLine,
        );
      }
    }
  }
}
console.log({ analyzed, total, high });
if (!analyzed || high) process.exitCode = 1;
