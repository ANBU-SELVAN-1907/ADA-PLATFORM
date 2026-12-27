import type { anchors, handoff } from "../lib/handoff.mjs";
import { snapshot, repository, limited } from "../lib/github.mjs";
import { orchestrate } from "../lib/orchestrator.mjs";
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
export type Settings = {
  cfg: Config;
  token: string;
  enabled: boolean;
  allowPrivate?: boolean;
};
export type Section = {
  id: string;
  title: string;
  summary: string;
  head: string[];
  items: string[][];
  count: number;
  next: string;
  findings: {
    title: string;
    detail: string;
    source: string;
    line?: number;
    action: string;
    test?: string;
  }[];
  ai: boolean;
  windows?: { path: string; startLine: number; endLine: number }[];
  durationMs?: number;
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
  modules?: {
    path: string;
    entry: boolean;
    clipped: boolean;
    symbols: { name: string; line: number }[];
    imports: { target: string; line: number }[];
  }[];
  signals?: ReturnType<typeof anchors>;
  handoff?: ReturnType<typeof handoff>;
  calls?: number;
  private: boolean;
};
export function source(r: Report, path: string, line?: number) {
  return (
    "https://github.com/" +
    r.slug +
    "/blob/" +
    r.commit +
    "/" +
    path.split("/").map(encodeURIComponent).join("/") +
    (line ? "#L" + line : "")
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
        " of " +
        r.sections.length +
        " sections enhanced by " +
        r.model +
        ". " +
        new Set(
          r.sections
            .filter((s) => s.ai)
            .flatMap((s) => s.windows?.map((w) => w.path) ?? []),
        ).size +
        " files excerpted for completed reviews. "
      : "Source analysis only. ") +
    "Findings reflect a sample at one commit. Verify interpretations against the linked files."
  );
}
export function mix(r: Report) {
  const rows = r.sections
    .find((s) => s.id === "stack")!
    .items.filter((row) => /^\d+ files$/.test(row[1]));
  const total = rows.reduce((sum, row) => sum + parseInt(row[1]), 0);
  return rows.slice(0, 5).map(([name, count], i) => ({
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
    cache: "no-store",
    redirect: "error",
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
    if (!res.ok)
      throw Object.assign(Error(statusMessage(res.status)), {
        status: res.status,
      });
    return interpret(
      cfg,
      action,
      JSON.parse(await limited(res, 3000000)),
      context,
    );
  }
  return api({ cfg, action, task, context }, timeout);
}
type Step = (
  id: string,
  status: string,
  stats?: { files: number; durationMs?: number },
) => void;
async function cloudDiscovery(
  repo: string,
  settings: Settings,
  signal: AbortSignal,
  step: Step,
): Promise<Report> {
  const { token, cfg, allowPrivate, enabled } = settings;
  const reply = await fetch("/api/discovery", {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    redirect: "error",
    body: JSON.stringify(
      !enabled
        ? { action: "source", repo, token }
        : {
            action: "discover",
            repo,
            token,
            cfg,
            allowPrivate,
          },
    ),
  });
  if (!reply.ok || !reply.body)
    throw Error(
      (await reply.json().catch(() => null))?.error ||
        "Discovery could not start. Please retry.",
    );
  const reader = reply.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "",
    size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 3000000)
        throw Error("The report exceeded the response limit.");
      const rows = (pending + value).split("\n");
      pending = rows.pop()!;
      for (const row of rows) {
        if (!row) continue;
        const event = JSON.parse(row);
        if (event.type === "files")
          step(
            "files",
            event.completed + " of " + event.total + " files checked",
          );
        if (event.type === "step") step(event.task, event.status, event.stats);
        if (event.type === "error") throw Error(event.error);
        if (event.type === "report") return event.report;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  throw Error("Discovery was interrupted. Please retry.");
}
export async function discover(
  input: string,
  settings: Settings,
  signal: AbortSignal,
  step: Step,
): Promise<Report> {
  const repo = repository(input);
  step("repo", "active");
  const { cfg, token, enabled } = settings;
  if (enabled && !isLocal(cfg))
    return cloudDiscovery(repo, settings, signal, step);
  let data: Awaited<ReturnType<typeof snapshot>>;
  try {
    if (!enabled) return await cloudDiscovery(repo, settings, signal, step);
    data = await api({ action: "snapshot", repo, token }, signal);
  } catch (e) {
    signal.throwIfAborted();
    if (token || !/GitHub rate|temporarily|upstream|timed out/.test(message(e)))
      throw e;
    data = await snapshot(
      repo,
      "",
      signal,
      (completed: number, total: number) =>
        step("files", completed + " of " + total + " files checked"),
    );
  }
  signal.throwIfAborted();
  step("repo", "done");
  const report = await orchestrate({
    data,
    model: enabled ? cfg.model : "",
    allowPrivate: settings.allowPrivate,
    step,
    signal,
    invoke: (task: string, ctx: unknown, timeout: AbortSignal) =>
      modelCall(cfg, "agent", timeout, task, ctx),
  });
  return report as Report;
}
