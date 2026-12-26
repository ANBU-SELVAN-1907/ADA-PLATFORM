import { snapshot, repository, limited } from "../lib/github.mjs";
import { contextFor, inspect, order } from "../lib/analysis.mjs";
import {
  payload,
  interpret,
  isLocal,
  providers,
  statusMessage,
} from "../lib/providers.mjs";
export type Config = {
  provider: keyof typeof providers;
  key: string;
  url: string;
  model: string;
};
export type Settings = { cfg: Config; token: string; enabled: boolean };
export type Section = {
  id: string;
  title: string;
  summary: string;
  head: string[];
  items: string[][];
  count: number;
  next: string;
  findings: { title: string; detail: string; source: string; action: string }[];
  ai: boolean;
  error?: string;
};
export type Report = {
  slug: string;
  date: string;
  branch: string;
  commit: string;
  total: number;
  truncated: boolean;
  paths: number;
  samples: string[];
  clipped: number;
  attempted: number;
  model: string;
  sections: Section[];
  private: boolean;
};
export function source(r: Report, path: string) {
  return (
    "https://github.com/" +
    r.slug +
    "/blob/" +
    r.commit +
    "/" +
    path.split("/").map(encodeURIComponent).join("/")
  );
}
export function scope(r: Report) {
  return (
    (r.truncated ? "Partial tree. " : "") +
    r.total.toLocaleString("en-US") +
    " indexed files · " +
    r.paths.toLocaleString("en-US") +
    " retained paths · " +
    r.samples.length +
    " of " +
    r.attempted +
    " selected files read · " +
    r.clipped +
    " shortened. " +
    (r.model
      ? r.sections.filter((s) => s.ai).length +
        " of 9 sections enhanced by " +
        r.model +
        ". "
      : "Source analysis only. ") +
    "Findings reflect a sample at one commit. Verify interpretations against the linked files."
  );
}
export function mix(r: Report) {
  const rows = r.sections
    .find((s) => s.id === "stack")!
    .items.filter((row) => /^\d+ files$/.test(row[1]));
  const total = rows.reduce((sum, row) => sum + parseInt(row[1]), 0);
  return rows
    .slice(0, 5)
    .map(([name, count], i) => ({
      name,
      count: parseInt(count),
      share: parseInt(count) / total,
      color: ["#EF581D", "#2D8278", "#7874C4", "#B98534", "#888C8A"][i],
    }));
}
export function message(e: unknown) {
  return e instanceof Error ? e.message : "Unable to complete the request.";
}
async function api(body: object, signal: AbortSignal) {
  const response = await fetch("/api/discovery", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data)
    throw Error(
      data?.error || "Discovery is temporarily unavailable. Please try again.",
    );
  return data;
}
export async function modelCall(
  cfg: Config,
  action: "models" | "test" | "agent",
  signal: AbortSignal,
  task?: string,
  context?: unknown,
) {
  const timeout = AbortSignal.any([
    signal,
    AbortSignal.timeout(action === "agent" ? 100000 : 35000),
  ]);
  if (isLocal(cfg)) {
    const req = payload(cfg, action, context, task);
    const res = await fetch(req.url, {
      method: req.body ? "POST" : "GET",
      body: JSON.stringify(req.body),
      headers: req.headers,
      signal: timeout,
      redirect: "error",
      credentials: "omit",
    }).catch(() => {
      throw Error(
        "Local gateway unreachable. Check the URL, browser permissions and CORS settings.",
      );
    });
    if (!res.ok) throw Error(statusMessage(res.status));
    return interpret(
      cfg,
      action,
      JSON.parse(await limited(res, 3000000)),
      context,
    );
  }
  return api({ cfg, action, task, context }, timeout);
}
export async function discover(
  input: string,
  settings: Settings,
  signal: AbortSignal,
  step: (id: string, status: string) => void,
): Promise<Report> {
  const repo = repository(input);
  step("repo", "active");
  const { cfg, token, enabled } = settings;
  let data: Awaited<ReturnType<typeof snapshot>>;
  try {
    data = await api({ action: "snapshot", repo, token }, signal);
  } catch (e) {
    signal.throwIfAborted();
    if (token || !/limit|temporarily|upstream|timed out/.test(message(e)))
      throw e;
    data = await snapshot(repo, "", signal as never);
  }
  signal.throwIfAborted();
  step("repo", "done");
  const sections = inspect(data) as Record<string, Section>;
  async function analyze(id: string) {
    signal.throwIfAborted();
    step(id, "active");
    const section = sections[id];
    if (enabled && data.samples.length) {
      try {
        const result = await modelCall(
          cfg,
          "agent",
          signal,
          id,
          contextFor(data, id, sections),
        );
        Object.assign(section, result, { ai: true });
      } catch (e) {
        signal.throwIfAborted();
        section.error = message(e);
      }
    }
    step(id, section.error ? "fallback" : "done");
  }
  const queue = order.slice(1);
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      while (queue.length) await analyze(queue.shift()!);
    }),
  );
  await analyze("overview");
  signal.throwIfAborted();
  const { slug, date, branch, commit, total, truncated, attempted } = data;
  return {
    slug,
    date,
    branch,
    commit,
    total,
    truncated,
    attempted,
    private: data.private,
    paths: data.paths.length,
    samples: data.samples.map((f: { path: string }) => f.path),
    clipped: data.samples.filter((f: { clipped: boolean }) => f.clipped).length,
    model: enabled ? cfg.model : "",
    sections: order.map((id) => sections[id]),
  };
}
