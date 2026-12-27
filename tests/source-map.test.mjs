import test from "node:test";
import assert from "node:assert/strict";
import { sourceMap } from "../lib/source-map.mjs";
import { orchestrate, agentOrder } from "../lib/orchestrator.mjs";
import { payload } from "../lib/providers.mjs";

function fixture(samples) {
  return {
    slug: "team/demo",
    commit: "a".repeat(40),
    branch: "main",
    samples,
    paths: samples.map((x) => x.path),
    total: samples.length,
    attempted: samples.length,
  };
}
test("entry traversal resolves local targets, handles cycles and skips ambiguous imports", () => {
  const index = sourceMap(
    fixture([
      {
        path: "lib/read.ts",
        body: 'import "../main";\nexport const read = () => 2;',
      },
      {
        path: "main.ts",
        body: 'import {read} from "./lib/read.js";\nimport "./either";\nexport function main() { return read(); }',
      },
      { path: "either.js", body: "// note" },
      { path: "either.ts", body: "// note" },
      {
        path: "pkg/run.py",
        body: "from .decode import decode\nasync def run():\n  return decode()",
      },
      { path: "pkg/decode.py", body: "def decode(): pass", clipped: true },
    ]),
  );
  assert.equal(index.length, 6);
  assert.equal(index[0].path, "main.ts");
  assert.deepEqual(index[0].imports, [{ target: "lib/read.ts", line: 1 }]);
  assert.deepEqual(index[1].symbols, [{ name: "read", line: 2 }]);
  assert.equal(index[4].imports[0].target, "pkg/decode.py");
  assert.equal(index[5].clipped, true);
});
test("ten independent roles cover all assigned files, then the coordinator receives ten briefs", async () => {
  const data = fixture(
    Array.from({ length: 83 }, (_, i) => ({
      path: "src/module" + i + ".ts",
      body:
        "export function role" +
        i +
        "(){return 5;}\n" +
        "// spacer\n".repeat(700),
    })),
  );
  const prompts = new Set(),
    contexts = new Map(),
    events = [];
  const report = await orchestrate({
    data,
    model: "fixture",
    signal: new AbortController().signal,
    step: (...args) => events.push(args),
    invoke: async (id, ctx) => {
      contexts.set(id, ctx);
      if (id !== "overview")
        prompts.add(
          payload(
            { provider: "gemini", model: "fixture", key: "example" },
            "agent",
            ctx,
            id,
          ).body.messages[0].content,
        );
      return { summary: "Section " + id, findings: [] };
    },
  });
  assert.equal(prompts.size, 10);
  assert.equal(contexts.size, 11);
  assert.equal([...contexts.keys()].at(-1), "overview");
  assert.equal(JSON.parse(contexts.get("overview").notes).length, 10);
  const all = new Set();
  for (const id of agentOrder) {
    const ctx = contexts.get(id);
    assert.equal(ctx.notes, "[]");
    assert.equal(ctx.excerpts.length, 83);
    assert.deepEqual(
      ctx.excerpts.map((e) => e.text),
      data.samples.map((f) => f.body),
    );
    for (const f of ctx.excerpts) all.add(f.path);
    assert.equal(
      events.find(([k, s]) => k === id && s === "active")[2].files,
      83,
    );
  }
  assert.equal(all.size, 83);
  assert.equal(
    report.sections.every((s) => s.ai && s.windows.length === 83),
    true,
  );
  assert.doesNotMatch(JSON.stringify(report), /spacer|return 5/);
});
