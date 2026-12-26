import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const vercel = json("vercel.json");
const set = new Map(
  vercel.headers[0].headers.map(({ key, value }) => [key.toLowerCase(), value]),
);
assert.equal(set.get("x-frame-options"), "DENY");
assert.equal(set.get("x-content-type-options"), "nosniff");
assert.match(set.get("strict-transport-security"), /max-age=\d{8,}/);
const csp = set.get("content-security-policy");
for (const item of [
  "default-src 'self'",
  "script-src 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
])
  assert.ok(
    csp
      .split(";")
      .map((x) => x.trim())
      .includes(item),
  );
assert.ok(!csp.includes("unsafe-eval"));
const packages = json("package-lock.json").packages;
for (const [name, pkg] of Object.entries(packages)) {
  if (!name) continue;
  assert.ok(
    pkg.resolved?.startsWith("https://registry.npmjs.org/"),
    "Unapproved registry for " + name,
  );
  assert.match(pkg.integrity, /^sha512-/);
}
console.log("Production headers and integrity metadata verified");
