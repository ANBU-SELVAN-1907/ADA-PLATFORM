import test from "node:test";
import assert from "node:assert/strict";
import { anchors, handoff } from "../lib/handoff.mjs";
import { orchestrate, pipelineOrder } from "../lib/orchestrator.mjs";
import { interpret } from "../lib/providers.mjs";
const samples = [
  {
    path: "src/actions.ts",
    body: "// main\nfetch(url)\ntry {} catch (e) {logger.error(e)}\nlocalStorage.setItem('item','example')",
  },
];
const data = {
  slug: "org/sample",
  branch: "main",
  commit: "a".repeat(40),
  paths: samples.map((s) => s.path),
  samples,
  attempted: 1,
  total: 1,
};
test("observed signal references have file and line but never extract data values", () => {
  const evidence = anchors([
    ...samples,
    { path: "test/unit.ts", body: "const v=AbortSignal.timeout(200)" },
  ]);
  assert.deepEqual(
    evidence.map((e) => [e.label, e.line]),
    [
      ["Storage access", 4],
      ["Outbound request", 2],
      ["Failure handling", 3],
      ["Logged event", 3],
    ],
  );
  assert.ok(evidence.every((e) => e.source === samples[0].path));
  assert.ok(!JSON.stringify(evidence).includes("example"));
});
test("no-key analysis produces a bounded handoff and stage durations", async () => {
  const states = [];
  const r = await orchestrate({
    data,
    signal: new AbortController().signal,
    step: (task, state) => states.push([task, state]),
  });
  assert.deepEqual(
    states
      .filter((s) => s[1] === "done")
      .map((s) => s[0])
      .sort(),
    [...pipelineOrder].sort(),
  );
  assert.ok(
    r.sections.every((s) => Number.isFinite(s.durationMs) && s.durationMs >= 0),
  );
  assert.equal(r.handoff.tickets.length, 5);
  assert.ok(r.handoff.prompt.includes(data.commit));
  assert.equal(r.handoff.tickets[1].line, 3);
  assert.equal(r.handoff.tickets[2].line, 4);
  assert.equal(r.handoff.tickets[3].line, 3);
  assert.equal(r.handoff.tickets[4].source, undefined);
  assert.equal(
    handoff({ ...r, signals: [], sections: [] }).tickets.some((t) => t.source),
    false,
  );
});
test("model verification instructions survive validated output and are redacted before export", async () => {
  const r = await orchestrate({
    data,
    model: "fixture",
    signal: new AbortController().signal,
    step: () => {},
    invoke: async (id, ctx) =>
      interpret(
        { provider: "gemini" },
        "agent",
        {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  summary: "Inspect the path",
                  findings: [
                    {
                      title: id,
                      action: "Check behavior",
                      source: samples[0].path,
                      anchor: "fetch(url)",
                      detail: "Client",
                      test: "Use synthetic data. token=secret-value",
                    },
                  ],
                }),
              },
            },
          ],
        },
        ctx,
      ),
  });
  assert.equal(r.handoff.tickets[1].test, "Use synthetic data. [redacted]");
  assert.equal(r.handoff.tickets[1].line, 2);
  assert.ok(!JSON.stringify(r).includes("secret-value"));
});
test("comments, imports and presentation strings do not establish telemetry or a schema", () => {
  const body = [
    "from pydantic import BaseModel",
    '// logger.info("hi")',
    'const caption = "Prometheus and OpenTelemetry"',
    '"- Health check /health"',
    "level=logging.INFO,",
    "class Payload(BaseModel):",
    'logger.info("start")',
    '@app.get("/api/v1/health")',
  ].join("\n");
  assert.deepEqual(
    anchors([{ path: "service.py", body }]).map((a) => [a.label, a.line]),
    [
      ["Input validation", 6],
      ["Logged event", 7],
      ["Health check", 8],
    ],
  );
});
