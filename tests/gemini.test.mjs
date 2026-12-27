import test from "node:test";
import assert from "node:assert/strict";
import { scrub, selectFiles } from "../lib/github.mjs";
import { interpret, validModelId } from "../lib/providers.mjs";
import { orchestrate } from "../lib/orchestrator.mjs";
const token = "AQ." + "test_".repeat(10);
const data = {
  slug: "org/demo",
  branch: "main",
  commit: "a".repeat(40),
  total: 1,
  paths: ["src/main.ts"],
  samples: [
    {
      path: "src/main.ts",
      body: "// example\n".repeat(400) + 'app.post("/example", handler);',
    },
  ],
};
const run = (invoke) =>
  orchestrate({
    data,
    signal: new AbortController().signal,
    model: "demo",
    step() {},
    invoke,
  });
test("Google authorization keys are stripped before sampling, listing and export", async () => {
  assert.equal(scrub("hello " + token + " world"), "hello [redacted] world");
  assert.equal(
    selectFiles([{ path: "src/" + token + ".js", size: 55 }]).length,
    0,
  );
  assert.equal(validModelId({ model: token, key: "dummy" }), false);
  assert.equal(validModelId({ model: "example", key: "example" }), false);
  assert.deepEqual(
    interpret({ provider: "gemini", key: token }, "models", {
      models: [
        { name: "models/" + token },
        { name: "models/gemini-3.1-flash-lite" },
      ],
    }).models,
    ["gemini-3.1-flash-lite"],
  );
  const report = await run(async (id, ctx) => {
    assert.ok(!JSON.stringify(ctx).includes(token));
    return { summary: "Observation " + token, findings: [] };
  });
  assert.equal(report.calls, 11);
  assert.ok(
    report.sections.every(
      (s) => s.ai && s.summary === "Observation [redacted]",
    ),
  );
});
test("full files preserve absolute line citations even for late routes", async () => {
  const r = await run(async (id, ctx) => {
    const f = ctx.excerpts[0];
    if (id === "flows") {
      assert.equal(f.startLine, 1);
      assert.equal(f.text, data.samples[0].body);
      assert.equal(ctx.branch, "main");
      assert.ok(f.text.includes("app.post"));
    }
    return {
      summary: "Route evidence",
      findings: [
        {
          source: f.path,
          anchor: 'app.post("/example", handler)',
          title: id === "flows" ? "Request path" : "Other",
          detail: "Observed declaration",
          action: "Verify contract",
        },
      ],
    };
  });
  assert.equal(r.sections.find((s) => s.id === "flows").findings[0].line, 401);
});
test("same-line observations are consolidated by topic while retaining other evidence", async () => {
  const r = await run(async (id) => ({
    summary: "Report",
    findings: [
      {
        source: "src/main.ts",
        anchor: "// example",
        title: "Repeated token",
        detail: "Check",
        action: "Inspect",
      },
      {
        source: "src/main.ts",
        anchor: "",
        title: "File observation",
        detail: "File",
        action: "Inspect",
      },
    ],
  }));
  assert.ok(r.sections.every((s) => s.findings.length === 1));
  const checks = await orchestrate({
    data: {
      ...data,
      samples: [{ path: "src/main.ts", body: "const allowedOrigins = hosts;" }],
    },
    signal: new AbortController().signal,
    model: "demo",
    step() {},
    invoke: async (id) => ({
      summary: "Details",
      findings: [
        {
          source: "src/main.ts",
          anchor: "const allowedOrigins",
          title: id === "docs" ? "Example configuration" : id + " CORS policy",
          detail: "Details",
          action: "Check",
        },
      ],
    }),
  });
  assert.deepEqual(
    checks.sections.filter((s) => s.findings.length).map((s) => s.id),
    ["security", "docs"],
  );
});
