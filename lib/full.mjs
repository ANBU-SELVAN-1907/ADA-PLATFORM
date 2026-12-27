import { plan, partitions, decodeFile } from "./corpus.mjs";
import { sourceMap, readingOrder } from "./source-map.mjs";
import { factsFor, inspect, order } from "./analysis.mjs";
import { anchors, handoff } from "./handoff.mjs";
import {
  agentOrder,
  verified,
  consolidate,
  safeFailure,
} from "./orchestrator.mjs";

export function sizing(files, provider, enabled) {
  const width = enabled ? (provider === "gemini" ? 220000 : 32000) : 1000000;
  const { groups, excluded } = plan(files, width);
  let bytes = 0,
    expected = 0;
  for (const group of groups) {
    const size = group.reduce((sum, f) => sum + f.size, 0);
    bytes += size;
    expected += Math.max(1, Math.ceil(size / width));
  }
  return { width, groups, excluded, bytes, expected };
}
async function pool(items, size, fn) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        await fn(items[i], i);
      }
    }),
  );
}
function mergeFacts(into, facts) {
  for (const [key, rows] of Object.entries(facts)) {
    const unique = ["controls", "db", "records", "telemetry"].includes(key);
    for (const row of rows)
      if (!unique || !into[key].some((r) => r[0] === row[0]))
        into[key].push(row);
  }
}
export async function fullRun({
  repo,
  model = "",
  allowPrivate = false,
  layout,
  invoke,
  signal,
  step,
  pause,
  cache,
}) {
  const { meta, files, read } = repo;
  if (meta.private && model && !allowPrivate)
    throw Error(
      "Enable private code sharing in GitHub access before running AI analysis.",
    );
  const { groups, excluded, width, expected } = layout;
  const exceptions = [...excluded],
    paths = groups.flat().map((f) => f.path),
    known = new Set(paths);
  const facts = factsFor([]),
    modules = [],
    receipts = [],
    signals = [],
    batches = [];
  const log = Object.fromEntries(
    agentOrder.map((id) => [
      id,
      { summary: "", findings: [], windows: [], passes: [], durationMs: 0 },
    ]),
  );
  let calls = 0,
    completed = 0,
    checked = 0,
    paused = false,
    restored = 0;
  async function runOne(id, ctx, number) {
    const key = cache
      ? number +
        "/" +
        id +
        "/" +
        Array.from(
          new Uint8Array(
            await crypto.subtle.digest(
              "SHA-256",
              new TextEncoder().encode(JSON.stringify(ctx)),
            ),
          ),
        ).join("-")
      : "";
    let result = await cache?.get(key);
    if (result) restored++;
    else {
      const start = performance.now();
      calls++;
      const output = await invoke(id, ctx, signal);
      signal.throwIfAborted();
      result = {
        ...verified(output, ctx),
        durationMs: Math.round(performance.now() - start),
      };
      try {
        await cache?.put(key, result);
      } catch {
        cache = undefined;
        step("storage", "Progress storage full · keep this tab open");
      }
    }
    return result;
  }
  async function review(excerpts) {
    const pass = batches.length + 1;
    const ranges = excerpts.map(({ path, startLine, offset, text }) => ({
      path,
      startLine,
      offset,
      characters: text.length,
      endLine: startLine + text.split("\n").length - 1,
    }));
    const batch = { pass, ranges, completed: [] };
    batches.push(batch);
    if (!model || paused) return;
    const progress = () => {
      step(
        "progress",
        String(
          Math.min(
            99,
            Math.floor((completed * 100) / (10 * Math.max(pass, expected))),
          ),
        ),
      );
      step("batch", "Batch " + pass + " of ≈" + Math.max(expected, pass));
    };
    progress();
    for (const id of agentOrder)
      step(id, "queued", { label: log[id].passes.length + " batches" });
    let pending = [...agentOrder];
    while (pending.length) {
      let issue = "";
      await pool(pending, 3, async (id) => {
        if (issue) return;
        const item = log[id];
        const ctx = {
          repo: meta.slug,
          commit: meta.commit,
          pass,
          excerpts,
          notes: item.summary,
        };
        step(id, "active", { label: "Batch " + pass });
        try {
          const result = await runOne(id, ctx, pass);
          item.summary = result.summary;
          item.findings.push(...result.findings);
          item.windows.push(...ranges);
          item.durationMs += result.durationMs;
          item.passes.push({
            pass,
            summary: result.summary,
            durationMs: result.durationMs,
          });
          batch.completed.push(id);
          completed++;
          step(id, "read", { label: "Batch " + pass });
          progress();
        } catch (e) {
          signal.throwIfAborted();
          issue = e.userMessage || safeFailure(e);
          step(id, "paused", { label: "Batch " + pass });
        }
      });
      if (!issue) break;
      pending = agentOrder.filter((id) => !batch.completed.includes(id));
      if (!pause || !(await pause(issue, pass))) {
        paused = true;
        break;
      }
    }
  }
  for (const group of groups) {
    signal.throwIfAborted();
    step("loading", "Reading files");
    const samples = [];
    await pool(group, 5, async (f, i) => {
      let attempts = 0;
      while (true) {
        try {
          samples[i] = decodeFile(f, await read(f));
          break;
        } catch (error) {
          signal.throwIfAborted();
          if (++attempts < 3) continue;
          if (
            pause &&
            (await pause(
              "GitHub could not read " +
                f.path +
                ". Check connectivity and repository access.",
              0,
            ))
          ) {
            attempts = 0;
            continue;
          }
          samples[i] = { reason: "Read failed" };
          break;
        }
      }
      step("files", ++checked + " of " + paths.length + " files checked");
    });
    const text = [];
    for (const [i, f] of samples.entries()) {
      if (f.reason) {
        exceptions.push({ path: group[i].path, reason: f.reason });
        continue;
      }
      text.push(f);
      receipts.push({
        path: f.path,
        bytes: f.bytes,
        characters: f.body.length,
        redacted: f.redacted,
        lines: f.body.split("\n").length,
      });
    }
    mergeFacts(facts, factsFor(text));
    for (const m of sourceMap({ samples: text, paths: known })) modules.push(m);
    for (const s of anchors(text))
      if (!signals.some((a) => a.label === s.label)) signals.push(s);
    step("loading", "");
    if (text.length && batches.length === 0) step("repo", "done");
    for (const batch of partitions(text, width)) await review(batch);
  }
  if (!receipts.length)
    throw Error(
      "No readable text files. Check repository access, file encodings and protected paths.",
    );
  const ordered = readingOrder(modules);
  const data = { ...meta, samples: receipts, paths };
  const sections = inspect(data, ordered, facts);
  for (const id of agentOrder) {
    const item = log[id],
      done = item.passes.length;
    if (model) {
      if (done) Object.assign(sections[id], item, { ai: true });
      if (done !== batches.length)
        sections[id].error =
          "Incomplete review. " +
          done +
          " of " +
          batches.length +
          " batches completed.";
    }
    step(id, sections[id].error ? "fallback" : "done", {
      label: model
        ? done + " / " + batches.length + " batches"
        : receipts.length + " files",
    });
  }
  step("overview", "active");
  if (model && !paused) {
    const notes = JSON.stringify(
      agentOrder.map((id) => ({ id, summary: log[id].summary })),
    );
    while (true) {
      try {
        Object.assign(
          sections.overview,
          await runOne(
            "overview",
            {
              repo: meta.slug,
              commit: meta.commit,
              pass: batches.length + 1,
              excerpts: [],
              notes,
            },
            0,
          ),
        );
        break;
      } catch (e) {
        signal.throwIfAborted();
        if (
          !pause ||
          !(await pause(e.userMessage || safeFailure(e), batches.length + 1))
        ) {
          sections.overview.error = safeFailure(e);
          break;
        }
      }
    }
  } else if (model)
    sections.overview.error =
      "Synthesis withheld because specialist coverage was incomplete.";
  step("overview", sections.overview.error ? "fallback" : "done");
  consolidate(sections);
  const coverage = {
    receipts,
    exceptions,
    batches,
    completed,
    restored,
    required: model ? batches.length * 10 : 0,
    redacted: receipts.filter((r) => r.redacted).length,
  };
  const report = {
    ...meta,
    paths: paths.length,
    samples: receipts.map((f) => f.path),
    attempted: paths.length,
    clipped: 0,
    model,
    calls,
    signals,
    modules: ordered,
    sections: order.map((id) => sections[id]),
    coverage,
  };
  if (!paused && !sections.overview.error) await cache?.clear().catch(() => {});
  return { ...report, handoff: handoff(report) };
}
