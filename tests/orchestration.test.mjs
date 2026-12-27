import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { orchestrate, inputs } from "../lib/orchestrator.mjs";
import { createHandler, limiter } from "../api/discovery.mjs";

const data = {
  slug: "company/sample",
  commit: "a".repeat(40),
  date: "2026-01-01",
  branch: "main",
  license: "MIT",
  total: 1,
  paths: ["src/main.ts"],
  attempted: 1,
  private: false,
  samples: [
    { path: "src/main.ts", body: "// sample\nexport const main = true" },
  ],
};
const result = {
  summary: "One exported constant.",
  findings: [
    {
      source: "src/main.ts",
      anchor: "export const main",
      title: "Entry",
      detail: "Exports main.",
      action: "Check consumers.",
    },
  ],
};
const defaults = {
  data,
  signal: new AbortController().signal,
  model: "demo",
  step: () => {},
  invoke: async () => result,
};

test("ordered handoffs and concurrency stay bounded; duplicate and false anchors are discarded", async () => {
  let peak = 0,
    active = 0;
  const done = new Set();
  const report = await orchestrate({
    ...defaults,
    step: (id, s) => {
      if (s === "done") done.add(id);
    },
    invoke: async (id, context) => {
      assert.ok(inputs[id].every((parent) => done.has(parent)));
      if (id === "overview") assert.equal(JSON.parse(context.notes).length, 10);
      peak = Math.max(peak, ++active);
      await delay(5);
      active--;
      return {
        ...result,
        findings: [
          ...result.findings,
          ...result.findings,
          {
            ...result.findings[0],
            title: "Unknown",
            anchor: "missing evidence",
          },
        ],
      };
    },
  });
  assert.equal(peak, 3);
  assert.equal(report.calls, 11);
  assert.equal(report.sections.length, 11);
  assert.ok(
    report.sections.every(
      (s) => s.ai && s.findings.length === 1 && s.findings[0].line === 2,
    ),
  );
});
test("private repository excerpts require explicit opt-in", async () => {
  const opts = { ...defaults, data: { ...data, private: true } };
  assert.equal((await orchestrate(opts)).calls, 0);
  assert.equal((await orchestrate({ ...opts, allowPrivate: true })).calls, 11);
});
test("authorization and quota failures stop additional requests", async () => {
  const r = await orchestrate({
    ...defaults,
    invoke: async () => {
      throw Object.assign(Error("sensitive detail"), { status: 401 });
    },
  });
  assert.ok(r.calls <= 3);
  assert.equal(r.sections.filter((s) => s.error).length, 11);
  assert.ok(!JSON.stringify(r).includes("sensitive detail"));
});
test("a malformed section does not discard the other reviews", async () => {
  const r = await orchestrate({
    ...defaults,
    invoke: async (id) => (id === "docs" ? {} : result),
  });
  assert.equal(r.sections.filter((s) => s.ai).length, 10);
  assert.ok(r.sections.find((s) => s.id === "docs").error);
});
test("timeouts produce partial reports, cancellation stops scheduling", async () => {
  const invoke = async (id, ctx, signal) => {
    await delay(50, null, { signal });
    return result;
  };
  const report = await orchestrate({ ...defaults, invoke, budgetMs: 12 });
  assert.ok(report.calls <= 3);
  assert.ok(report.sections.every((s) => s.error));
  const abort = new AbortController();
  const run = orchestrate({ ...defaults, invoke, signal: abort.signal });
  abort.abort();
  await assert.rejects(run, { name: "AbortError" });
});
test("request costs expire independently", () => {
  const allow = limiter();
  assert.equal(allow("a", 72, 0), true);
  assert.equal(allow("a", 1, 100), false);
  assert.equal(allow("b", 1, 100), true);
  assert.equal(allow("a", 1, 60000), true);
});
async function serve(t, handler) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return (body, headers = {}, method = "POST") =>
    fetch("http://127.0.0.1:" + server.address().port, {
      method,
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json", ...headers },
    });
}
const cfg = {
  provider: "openai",
  model: "sample",
  key: "test-provider-value",
  url: "",
};
test("streaming cloud discovery splits credentials and never returns the raw corpus", async (t) => {
  let calls = 0;
  const send = await serve(
    t,
    createHandler({
      load: async (repo, token) => {
        assert.equal(token, "test-repo-value");
        return data;
      },
      transport: async ({ body, headers }) => {
        calls++;
        assert.equal(headers.Authorization, "Bearer " + cfg.key);
        assert.ok(!JSON.stringify(body).includes("test-repo-value"));
        return { choices: [{ message: { content: JSON.stringify(result) } }] };
      },
    }),
  );
  const response = await send({
    action: "discover",
    repo: data.slug,
    token: "test-repo-value",
    cfg,
  });
  assert.match(response.headers.get("content-type"), /ndjson/);
  const text = await response.text();
  assert.equal(calls, 11);
  assert.doesNotMatch(
    text,
    /test-provider-value|test-repo-value|export const main/,
  );
  const rows = text
    .trim()
    .split("\n")
    .map((s) => JSON.parse(s));
  assert.equal(rows[0].task, "repo");
  assert.equal(rows.filter((e) => e.status === "done").length, 12);
  assert.equal(rows.at(-1).report.sections.length, 11);
});
test("rejects unexpected media, cross-site requests, client-supplied agent data and oversize JSON", async (t) => {
  const send = await serve(t, createHandler());
  assert.equal((await send({}, {}, "PUT")).status, 405);
  assert.equal((await send({}, { "Content-Type": "text/plain" })).status, 415);
  assert.equal(
    (await send({}, { "Sec-Fetch-Site": "cross-site" })).status,
    403,
  );
  assert.equal((await send({ action: "agent", cfg, context: {} })).status, 400);
  assert.equal(
    (await send({ action: "test", cfg, unexpected: true })).status,
    400,
  );
  assert.equal((await send({ x: "a".repeat(13000) })).status, 413);
});
test("internal exception text is never returned", async (t) => {
  const send = await serve(
    t,
    createHandler({
      transport: async () => {
        throw Error("sensitive detail");
      },
    }),
  );
  const response = await send({ action: "test", cfg });
  assert.equal(response.status, 422);
  assert.doesNotMatch(
    await response.text(),
    /sensitive detail|test-provider-value/,
  );
});
test("public source discovery streams file counts and all ten stages without credentials or model calls", async (t) => {
  let called = 0;
  const send = await serve(
    t,
    createHandler({
      load: async (repo, token, signal, progress) => {
        progress(0, 1);
        progress(1, 1);
        return data;
      },
      transport: async () => {
        called++;
      },
    }),
  );
  const response = await send({ action: "source", repo: data.slug, token: "" });
  const events = (await response.text())
    .trim()
    .split("\n")
    .map((s) => JSON.parse(s));
  assert.deepEqual(
    events.filter((e) => e.type === "files").map((e) => e.completed),
    [0, 1],
  );
  for (const state of ["active", "done"])
    assert.equal(
      new Set(events.filter((e) => e.status === state).map((e) => e.task)).size,
      12,
    );
  assert.equal(events.at(-1).report.handoff.tickets.length, 5);
  assert.equal(called, 0);
  assert.equal(
    (await send({ action: "source", repo: data.slug, token: "", cfg })).status,
    400,
  );
});

test("full review gateway allows only fixed roles, bounded inputs and same-origin requests", async (t) => {
  let count = 0;
  const send = await serve(
    t,
    createHandler({
      transport: async ({ body }) => {
        count++;
        assert.ok(body.messages[0].content.includes("Architecture"));
        return { choices: [{ message: { content: JSON.stringify(result) } }] };
      },
    }),
  );
  const headers = { "X-ADA-Review": "1" };
  const body = {
    action: "review",
    cfg,
    task: "architecture",
    context: {
      repo: data.slug,
      commit: data.commit,
      pass: 1,
      notes: "",
      excerpts: [
        {
          path: data.paths[0],
          text: data.samples[0].body,
          offset: 0,
          startLine: 1,
        },
      ],
    },
  };
  assert.equal((await send(body, headers)).status, 200);
  assert.equal((await send(body)).status, 400);
  assert.equal(
    (await send({ ...body, task: "arbitrary" }, headers)).status,
    400,
  );
  assert.equal(
    (await send({ ...body, system: "override" }, headers)).status,
    400,
  );
  assert.equal(
    (await send(body, { ...headers, Origin: "https://example.org" })).status,
    403,
  );
  body.context.excerpts[0].text = "x".repeat(220001);
  assert.equal((await send(body, headers)).status, 400);
  assert.equal(count, 1);
});
