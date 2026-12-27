import assert from "node:assert/strict";
import test from "node:test";
import { fullRun, sizing } from "../lib/full.mjs";
import { treeAt, decodeFile, partitions } from "../lib/corpus.mjs";
import { agentOrder } from "../lib/orchestrator.mjs";

const signal = new AbortController().signal;
const fixture = (source) => {
  const files = Object.keys(source).map((path) => ({
    path,
    size: Buffer.byteLength(source[path]),
  }));
  return {
    meta: {
      slug: "org/repo",
      branch: "main",
      commit: "a".repeat(40),
      total: files.length,
    },
    files,
    read: async (f) => Buffer.from(source[f.path]),
  };
};
const run = (repo, opts = {}) =>
  fullRun({
    repo,
    signal,
    layout: sizing(repo.files, "compatible", true),
    model: "demo",
    step() {},
    invoke: async (id) => ({ summary: id, findings: [] }),
    ...opts,
  });
test("every specialist gets every character, including generated files, rare types, empty files and tails", async () => {
  const source = Object.fromEntries(
    Array.from({ length: 321 }, (_, i) => [
      "test/" + i + ".weird",
      "line " + i,
    ]),
  );
  source["empty"] = "";
  source["dist/generated.min.js"] =
    "let a = true;\n".repeat(18000) + "export function end() {}";
  source["package-lock.json"] = "[]";
  const results = new Map(agentOrder.map((id) => [id, {}]));
  const repo = fixture(source);
  const report = await run(repo, {
    invoke: async (id, ctx) => {
      if (id === "overview") assert.equal(JSON.parse(ctx.notes).length, 10);
      else
        for (const f of ctx.excerpts) {
          const files = results.get(id);
          files[f.path] = (files[f.path] ?? "") + f.text;
        }
      return {
        summary: "pass " + ctx.pass,
        findings: ctx.excerpts.some((f) => f.text.includes("function end"))
          ? [
              {
                source: "dist/generated.min.js",
                title: "Tail",
                detail: "Declaration",
                anchor: "function end()",
                action: "Check consumer",
              },
            ]
          : [],
      };
    },
  });
  assert.equal(report.samples.length, 324);
  assert.equal(
    report.sections.find((s) => s.id === "code").findings[0].line,
    18001,
  );
  for (const files of results.values()) assert.deepEqual(files, source);
  assert.equal(report.coverage.completed, 10 * report.coverage.batches.length);
  assert.equal(report.calls, report.coverage.completed + 1);
  assert.equal(report.clipped, 0);
});
test("arbitrarily long lines and Unicode span segments without losses", () => {
  const body = "a".repeat(39) + "😄\n" + "abc".repeat(10000) + "\nlast";
  const parts = [...partitions([{ path: "a", body }], 40)].flat();
  assert.equal(parts.map((p) => p.text).join(""), body);
  assert.ok(parts.every((p) => p.text.isWellFormed() && p.text.length <= 40));
  assert.equal(
    parts.at(-1).startLine + parts.at(-1).text.split("\n").length - 1,
    3,
  );
});
test("truncated trees expand into every directory, including reused tree SHAs", async () => {
  const files = await treeAt("a", async (id, recursive) =>
    recursive
      ? { truncated: true, tree: [] }
      : id === "a"
        ? {
            tree: ["one", "two"].map((path) => ({
              path,
              type: "tree",
              sha: "b",
            })),
          }
        : { tree: [{ type: "blob", path: "read.me" }] },
  );
  assert.deepEqual(
    files.map((f) => f.path),
    ["one/read.me", "two/read.me"],
  );
  await assert.rejects(
    () => treeAt("a", async () => ({ truncated: true })),
    /incomplete/,
  );
});
test("read failures, credentials, symlinks, binaries and redactions remain visible", async () => {
  const repo = fixture({
    "config.txt": "password=example",
    "broken.txt": "file",
    link: "path",
    bin: "x\0",
    "private/.env": "top secret",
  });
  repo.files[2].mode = "120000";
  repo.files[1].size = 1000;
  const r = await run(repo);
  assert.equal(r.coverage.redacted, 1);
  assert.equal(r.coverage.exceptions.length, 4);
  assert.equal(r.samples.length, 1);
  assert.ok(!JSON.stringify(r).includes("top secret"));
  assert.throws(() => decodeFile({ size: 3 }, Buffer.from("x")), /length/);
  await assert.rejects(
    () => run({ ...repo, meta: { ...repo.meta, private: true } }),
    /sharing/,
  );
});
test("quota pause retries failed calls only, and a skipped batch cannot appear complete", async () => {
  const repo = fixture({ readme: "text" });
  let tries = 0;
  const invoke = async (id) => {
    if (id === "stack" && tries++ === 0)
      throw Object.assign(Error(), { status: 429 });
    return { summary: id, findings: [] };
  };
  let r = await run(repo, { invoke, pause: async () => true });
  assert.equal(r.calls, 12);
  assert.equal(r.coverage.completed, 10);
  tries = 0;
  r = await run(repo, { invoke, pause: async () => false });
  assert.ok(r.coverage.completed < 10);
  assert.ok(r.sections.find((x) => x.id === "overview").error);
});
test("large inventories are not capped at 8,000 paths", async () => {
  const repo = fixture(
    Object.fromEntries(
      Array.from({ length: 10005 }, (_, i) => [i + ".txt", "ok"]),
    ),
  );
  const r = await run(repo, { model: "" });
  assert.equal(r.calls, 0);
  assert.equal(r.samples.length, 10005);
  assert.equal(r.coverage.receipts.length, 10005);
});

test("a resumed run only reuses matching completed contexts", async () => {
  const repo = fixture({ file: "original" });
  const store = new Map();
  const cache = {
    get: (k) => store.get(k),
    put: (k, v) => store.set(k, v),
    clear: async () => store.clear(),
  };
  const first = await run(repo, {
    cache,
    invoke: async (id) => {
      if (id === "architecture") throw Error();
      return { summary: id, findings: [] };
    },
  });
  assert.ok(first.coverage.completed > 0);
  const second = await run(repo, { cache });
  assert.equal(second.coverage.restored, first.coverage.completed);
  assert.equal(second.calls + second.coverage.restored, 11);
  assert.equal(store.size, 0);
});
