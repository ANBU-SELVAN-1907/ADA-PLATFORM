import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import handler from "../api/discovery.mjs";
import { publicAddress, send } from "../lib/transport.mjs";
import { selectFiles, scrub, repository } from "../lib/github.mjs";
import { inspect, contextFor, order } from "../lib/analysis.mjs";
import {
  interpret,
  payload,
  providers,
  isLocal,
  endpoint,
} from "../lib/providers.mjs";
const data = {
  slug: "org/name",
  total: 3,
  branch: "main",
  license: "MIT",
  description: "Example",
  commit: "a".repeat(40),
  paths: ["package.json", "src/main.ts", "README.md"],
  samples: [
    {
      path: "package.json",
      body: '{"dependencies":{"express":"^5.0.0"},"scripts":{"test":"node --test"}}',
    },
    {
      path: "src/main.ts",
      body: "import { rediscovery } from './scrollbar'; app.get('/items',callback)",
    },
    { path: "README.md", body: "Read me" },
  ],
};
test("only GitHub owner/repo or canonical https URLs", () => {
  for (const input of ["org/name", "https://github.com/org/name.git/"])
    assert.equal(repository(input), "org/name");
  for (const input of [
    "org/..",
    "owner/.git",
    "user@github.com/o/n",
    "https://github.com.invalid/o/n",
    "https://github.com/org/name?a",
    "org/name/tree/main",
  ])
    assert.throws(() => repository(input));
});
test("include large and generated files while protecting sensitive paths and symlinks", () => {
  const tree = [
    "src/app.ts",
    "secrets.py",
    "keys/.env.json",
    "node_modules/a/index.js",
    "dist/a.ts",
    "a.min.js",
    "foo/credentials.ts",
  ].map((path) => ({ path, size: 4 }));
  assert.deepEqual(
    selectFiles([
      ...tree,
      { path: "index.ts", mode: "120000" },
      { path: "server.js", size: 2000000 },
    ]),
    [tree[0], tree[3], tree[4], tree[5], { path: "server.js", size: 2000000 }],
  );
  assert.equal(
    selectFiles(Array.from({ length: 70 }, (_, i) => ({ path: i + ".js" })))
      .length,
    70,
  );
});
test("redacts likely key material", () => {
  assert.equal(
    scrub('x\nAPI_KEY = "private-value"\npassword=hidden\nz'),
    "x\n[redacted]\n[redacted]\nz",
  );
});
test("sections derive from observed evidence with version and route details", () => {
  const s = inspect(data);
  assert.equal(Object.keys(s).length, 11);
  assert.deepEqual(s.flows.items[0], ["GET", "/items", "src/main.ts"]);
  assert.equal(s.dependencies.items.length, 1);
  assert.match(s.dependencies.items[0][1], /\^5\.0\.0/);
  assert.equal(s.telemetry.items.length, 0);
  assert.equal(s.docs.items[1][0], "test");
  assert.ok(
    contextFor(data, "overview", s).notes.includes(s.architecture.summary),
  );
  assert.ok(order.every((id) => s[id]));
});
test("model URLs use provider-specific authentication and paths", () => {
  for (const id of Object.keys(providers)) {
    const cfg = {
      provider: id,
      key: "test-value",
      model: "chat-test",
      url: "https://provider.example/v1",
    };
    const { headers, url } = payload(cfg, "models");
    assert.match(url, /\/models/);
    assert.ok(Object.values(headers).some((v) => v.includes("test-value")));
    assert.ok(!url.includes("test-value"));
    assert.equal(payload(cfg, "test").body.model, cfg.model);
  }
  assert.throws(() =>
    endpoint({
      provider: "compatible",
      url: "https://name:pass@test.example/v1",
    }),
  );
  assert.ok(
    isLocal({ provider: "omniroute", url: "http://localhost:20128/v1" }),
  );
});
test("Gemini model capabilities, OpenAI lists, chat validation", () => {
  const cfg = { provider: "gemini" };
  assert.deepEqual(
    interpret(cfg, "models", {
      models: [
        {
          name: "models/chat",
          supportedGenerationMethods: ["generateContent"],
        },
        { name: "models/vector", supportedGenerationMethods: ["embedContent"] },
      ],
    }).models,
    ["chat"],
  );
  assert.deepEqual(
    interpret({}, "models", { data: [{ id: "a" }, { id: "a" }, { id: "b" }] })
      .models,
    ["a", "b"],
  );
  assert.throws(() => interpret({}, "test", { choices: [] }));
  assert.deepEqual(
    interpret({ provider: "anthropic" }, "test", {
      content: [{ type: "text", text: "OK" }],
    }),
    { ok: true },
  );
});
test("drops unsupported citations and rejects malformed findings", () => {
  const f = {
    title: "Route",
    source: "src/main.ts",
    detail: "One route",
    action: "Verify access",
  };
  const result = interpret(
    {},
    "agent",
    {
      choices: [
        {
          message: {
            content: JSON.stringify({
              summary: "Example.",
              findings: [f, { ...f, source: "fictional.ts" }],
            }),
          },
        },
      ],
    },
    { excerpts: data.samples },
  );
  assert.deepEqual(result.findings, [f]);
  assert.throws(() =>
    interpret({}, "agent", { choices: [{ message: { content: "no" } }] }, {}),
  );
});
test("no requests to non-public networks or unencrypted remote URLs", async () => {
  for (const ip of [
    "127.0.0.1",
    "0.0.0.0",
    "169.254.169.254",
    "10.1.2.3",
    "192.168.10.2",
    "::1",
    "fc00::1",
    "::ffff:127.0.0.1",
  ])
    assert.equal(publicAddress(ip), false);
  assert.equal(publicAddress("8.8.8.8"), true);
  await assert.rejects(send({ url: "http://example.org/v1" }));
  await assert.rejects(send({ url: "https://127.0.0.1/v1" }));
});
test("API health, validation, no-store, same-origin", async (t) => {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + server.address().port;
  const check = await fetch(url);
  assert.equal(check.headers.get("cache-control"), "private, no-store");
  assert.equal((await check.json()).status, "ok");
  const opts = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  };
  assert.equal((await fetch(url, opts)).status, 400);
  assert.equal(
    (
      await fetch(url, {
        ...opts,
        headers: { ...opts.headers, Origin: "https://example.org" },
      })
    ).status,
    403,
  );
});
test("sample prioritizes production paths and keeps test routes separate", () => {
  const sample = {
    ...data,
    paths: [...data.paths, "tests/main.ts"],
    samples: [
      ...data.samples,
      { path: "tests/main.ts", body: "app.get('/fake',test)" },
    ],
  };
  const result = inspect(sample);
  assert.ok(result.overview.summary.includes("Express"));
  assert.ok(!result.flows.items.some((row) => row.includes("/fake")));
  const picked = selectFiles([
    { path: "tests/main.ts" },
    { path: "packages/api/src/server.ts" },
  ]);
  assert.equal(picked[0].path, "packages/api/src/server.ts");
});
test("Gemini uses native model listing and Bearer chat authentication", () => {
  const cfg = { provider: "gemini", model: "test-model", key: "example" };
  assert.equal(payload(cfg, "models").headers["x-goog-api-key"], cfg.key);
  assert.equal(payload(cfg, "test").headers.Authorization, "Bearer example");
});
