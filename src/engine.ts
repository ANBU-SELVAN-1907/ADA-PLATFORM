import type { anchors, handoff } from "../lib/handoff.mjs";
import { repository, limited } from "../lib/github.mjs";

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
  passes?: { pass: number; summary: string; durationMs: number }[];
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
  coverage?: {
    receipts: {
      path: string;
      bytes: number;
      redacted: boolean;
      lines: number;
      characters: number;
    }[];
    exceptions: { path: string; reason: string }[];
    batches: {
      pass: number;
      completed: string[];
      ranges: {
        path: string;
        startLine: number;
        endLine: number;
        offset: number;
        characters: number;
      }[];
    }[];
    redacted: number;
    completed: number;
    required: number;
    restored: number;
  };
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
  const c = r.coverage;
  if (c) {
    return (
      [
        r.samples.length + " of " + r.total + " tracked files read as text",
        c.exceptions.length + " unavailable or protected",
        c.redacted + " files with redactions",
        r.model
          ? c.completed +
            " of " +
            c.required +
            " specialist batches · " +
            r.sections.filter((s) => s.ai && !s.error).length +
            " of 11 sections complete with " +
            r.model
          : "Source analysis only",
      ].join(" · ") + ". Verify interpretations against the linked files."
    );
  }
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
