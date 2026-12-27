import { sourceMap } from "./source-map.mjs";
import { anchors, handoff } from "./handoff.mjs";
import { redactGemini } from "./github.mjs";
import { contextFor, inspect, order } from "./analysis.mjs";

// A dependency becomes available after either a validated response or its
// deterministic fallback. Expensive synthesis is always scheduled last.
export const agentOrder = [
  "stack",
  "dependencies",
  "infrastructure",
  "docs",
  "architecture",
  "code",
  "flows",
  "data",
  "security",
  "telemetry",
];
export const inputs = Object.fromEntries(agentOrder.map((id) => [id, []]));
inputs.overview = agentOrder;
export const pipelineOrder = [...agentOrder, "overview"];

function safeText(value, max) {
  return redactGemini(String(value))
    .slice(0, max)
    .replace(
      /(?:password|api[_-]?key|access[_-]?key|authorization|secret|token)\s*[:=]\s*\S+|bearer\s+[\w.+/-]{8,}|(?:gh[pousr]_|github_pat_|sk-|AIza|xox[baprs]-|glpat-|npm_|AKIA)[a-zA-Z0-9_.-]{10,}|[\w+/=-]{56,}/gi,
      "[redacted]",
    )
    .replace(/[\u2066-\u2069\u202A-\u202E]/g, "")
    .trim();
}
function brief(section) {
  return {
    section: section.title,
    mode: section.ai ? "model" : "source",
    summary: safeText(section.summary, 560),
    evidence: section.findings
      .slice(0, 2)
      .map(({ title, source, line }) => ({ title, source, line })),
  };
}
function context(data, id, sections, modules) {
  const base = contextFor(data, id, sections);
  const priors = inputs[id].map((k) => brief(sections[k]));
  // Only paths and previously redacted excerpts are forwarded. No credentials or deployment data.
  return {
    ...base,
    notes: JSON.stringify(priors),
    modules: base.excerpts.flatMap(({ path, startLine, text }) => {
      const m = modules.find((f) => f.path === path);
      if (!m) return [];
      const end = startLine + text.split("\n").length;
      const inside = (x) => x.line >= startLine && x.line < end;
      return [
        {
          path,
          symbols: m.symbols.filter(inside).slice(0, 8),
          imports: m.imports.filter(inside).slice(0, 5),
        },
      ];
    }),
    observations: sections[id].items
      .slice(0, 12)
      .map((row) => row.map((value) => safeText(value, 160))),
  };
}
export function verified(raw, ctx) {
  if (!raw || typeof raw.summary !== "string" || !Array.isArray(raw.findings))
    throw Error("Invalid model result.");
  const summary = safeText(raw.summary, 1700);
  if (!summary || summary === "[redacted]") throw Error("No usable summary.");
  const seen = new Set(),
    findings = [];
  for (const item of raw.findings) {
    const file = ctx.excerpts.find((f) => f.path === item?.source);
    if (
      !file ||
      ![item.title, item.detail, item.action].every(
        (s) => typeof s === "string" && s.trim(),
      )
    )
      continue;
    const key = item.source + ":" + item.title.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const f = {
      title: safeText(item.title, 120),
      detail: safeText(item.detail, 800),
      action: safeText(item.action, 400),
      source: item.source,
      ...(typeof item.test === "string" && item.test.trim()
        ? { test: safeText(item.test, 360) }
        : {}),
    };
    // Source anchors can only come from a unique, exact excerpt match.
    const anchor = typeof item.anchor === "string" ? item.anchor.trim() : "";
    if (anchor) {
      const start = file.text.indexOf(anchor);
      if (
        anchor.length < 6 ||
        /[\r\n]/.test(anchor) ||
        start < 0 ||
        start !== file.text.lastIndexOf(anchor) ||
        anchor.includes("[redacted]")
      )
        continue;
      f.line =
        (file.startLine ?? 1) -
        1 +
        file.text.slice(0, start).split("\n").length;
    }
    if (
      [f.title, f.detail, f.action].some(
        (value) => !value || value === "[redacted]",
      )
    )
      continue;
    findings.push(f);
    if (findings.length === 4) break;
  }
  return { summary, findings, ai: true };
}
export function safeFailure(error) {
  if (error?.name === "TimeoutError")
    return "The model exceeded its time budget.";
  if ([401, 403].includes(error?.status))
    return "The provider declined access. Check the key and model permissions.";
  if ([402, 429].includes(error?.status))
    return "The provider quota or rate limit was reached.";
  if ([400, 404, 422].includes(error?.status))
    return "Check the model ID and provider compatibility.";
  return "No usable response from the model. Check model settings and availability.";
}
export async function orchestrate({
  data,
  model = "",
  invoke,
  step,
  signal,
  allowPrivate = false,
  agentMs = 49000,
  budgetMs = 220000,
}) {
  const modules = sourceMap(data);
  const sections = inspect(data, modules);
  const completed = new Set(),
    running = new Map();
  const budget = AbortSignal.timeout(budgetMs);
  let stopped =
    data.private && !allowPrivate
      ? "Private code sharing is off. Enable it under GitHub access to use AI."
      : !data.samples.length
        ? "No eligible file content could be read."
        : "";
  let calls = 0;
  async function worker(id) {
    const section = sections[id];
    const started = performance.now();
    const ctx =
      model && !stopped && !budget.aborted
        ? context(data, id, sections, modules)
        : null;
    section.windows =
      ctx?.excerpts.map(({ path, startLine, text }) => ({
        path,
        startLine,
        endLine: startLine + text.split("\n").length - 1,
      })) ?? [];
    step(id, "active", { files: section.windows.length });
    if (model) {
      if (budget.aborted) stopped = "The analysis time budget ended.";
      if (stopped) section.error = stopped;
      else {
        const limit = AbortSignal.any([
          signal,
          budget,
          AbortSignal.timeout(agentMs),
        ]);
        try {
          calls++;
          const result = await invoke(id, ctx, limit);
          limit.throwIfAborted();
          Object.assign(section, verified(result, ctx));
        } catch (error) {
          signal.throwIfAborted();
          section.error = safeFailure(limit.aborted ? limit.reason : error);
          if ([400, 401, 402, 403, 404, 429].includes(error?.status))
            stopped = section.error;
        }
      }
    }
    signal.throwIfAborted();
    section.durationMs = Math.round(performance.now() - started);
    completed.add(id);
    step(id, section.error ? "fallback" : "done", {
      files: section.windows.length,
      durationMs: section.durationMs,
    });
  }
  while (completed.size < pipelineOrder.length) {
    signal.throwIfAborted();
    for (const id of pipelineOrder) {
      if (running.size >= 3) break;
      if (
        completed.has(id) ||
        running.has(id) ||
        !inputs[id].every((k) => completed.has(k))
      )
        continue;
      running.set(
        id,
        worker(id).finally(() => running.delete(id)),
      );
    }
    if (!running.size) throw Error("Workflow could not be resolved.");
    await Promise.race(running.values());
  }
  const { slug, date, branch, commit, total, truncated, attempted } = data;
  consolidate(sections);
  const report = {
    modules,
    signals: anchors(data.samples),
    slug,
    date,
    branch,
    commit,
    total,
    truncated,
    attempted,
    private: data.private,
    paths: data.paths.length,
    samples: data.samples.map((f) => f.path),
    clipped: data.samples.filter((f) => f.clipped).length,
    model,
    calls,
    sections: order.map((id) => sections[id]),
  };
  return { ...report, handoff: handoff(report) };
}

// Assign repeated observations at the same line to the most relevant review.
// Keep distinct topics, even when they share a file and line.
export function consolidate(sections) {
  const seen = new Map();
  for (const id of [
    "security",
    "telemetry",
    "infrastructure",
    "code",
    "data",
    "flows",
    "stack",
    "dependencies",
    "architecture",
    "docs",
    "overview",
  ]) {
    const section = sections[id];
    section.findings = section.findings.filter((f) => {
      if (!f.line) return true;
      const key = f.source + ":" + f.line;
      const words = new Set(f.title.toLowerCase().match(/[a-z0-9]{4,}/g) || []);
      const prior = seen.get(key) || [];
      if (
        prior.some((p) => {
          const shared = [...words].filter((w) => p.has(w));
          return (
            shared.length >= 2 ||
            shared.some((w) =>
              [
                "cors",
                "tracing",
                "telemetry",
                "authentication",
                "authorization",
              ].includes(w),
            )
          );
        })
      )
        return false;
      seen.set(key, [...prior, words]);
      return true;
    });
  }
}
