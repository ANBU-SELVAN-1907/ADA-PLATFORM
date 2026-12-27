import { z } from "zod";
import { snapshot, repository } from "../lib/github.mjs";
import { tasks } from "../lib/providers.mjs";
import { orchestrate, verified } from "../lib/orchestrator.mjs";
import {
  validModelId,
  endpoint,
  payload,
  interpret,
  providers,
  statusMessage,
} from "../lib/providers.mjs";
import { send } from "../lib/transport.mjs";
import { randomUUID } from "node:crypto";

const maxInput = 12288;
const config = z.strictObject({
  provider: z.enum(Object.keys(providers)),
  key: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .regex(/^[!-~]+$/),
  model: z
    .string()
    .trim()
    .max(250)
    .regex(/^[^\x00-\x1f\x7f]*$/),
  url: z.string().trim().max(500),
});
const reviewSchema = z
  .strictObject({
    action: z.literal("review"),
    task: z.enum(Object.keys(tasks)),
    cfg: config,
    context: z.strictObject({
      repo: z.string().max(300),
      commit: z.string().regex(/^[a-f0-9]{40,64}$/),
      pass: z.number().int().positive(),
      notes: z.string().max(30000),
      excerpts: z
        .array(
          z.strictObject({
            path: z.string().min(1).max(4096),
            startLine: z.number().int().positive(),
            offset: z.number().int().nonnegative(),
            text: z.string().max(220000),
          }),
        )
        .max(180),
    }),
  })
  .refine(
    ({ task, context }) =>
      (task === "overview"
        ? context.excerpts.length === 0
        : context.excerpts.length > 0) &&
      context.excerpts.reduce((sum, f) => sum + f.text.length, 0) <= 220000,
  );
const repo = {
  repo: z.string().min(3).max(300),
  token: z
    .string()
    .max(512)
    .regex(/^[!-~]*$/),
};
const schema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("source"), ...repo }),
  z.strictObject({ action: z.literal("snapshot"), ...repo }),
  z.strictObject({
    action: z.literal("discover"),
    ...repo,
    cfg: config,
    allowPrivate: z.boolean().default(false),
  }),
  z.strictObject({ action: z.enum(["models", "test"]), cfg: config }),
]);

export function limiter() {
  const windows = new Map();
  return (ip, weight, now = Date.now()) => {
    let item = windows.get(ip);
    if (!item || item.until <= now) {
      if (windows.size >= 5000)
        for (const [k, v] of windows) if (v.until <= now) windows.delete(k);
      if (windows.size >= 5000) return false;
      windows.set(ip, (item = { until: now + 60000, cost: 0 }));
    }
    return (item.cost += weight) <= 72;
  };
}
async function read(req, maxInput, review) {
  let data = req.body;
  if (data === undefined) {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > maxInput) throw new RangeError();
      chunks.push(chunk);
    }
    data = Buffer.concat(chunks).toString();
  }
  if (typeof data !== "string") data = JSON.stringify(data);
  if (Buffer.byteLength(data) > maxInput) throw new RangeError();
  return (review ? reviewSchema : schema).parse(JSON.parse(data));
}
function upstreamError(e) {
  if (e?.status) return statusMessage(e.status);
  if (e?.name === "TimeoutError")
    return "The provider timed out. Please retry.";
  if (
    e instanceof Error &&
    /^(Use the full repository|GitHub |This repository |Repository unavailable|Use the current GitHub|The response exceeds|Enter a GitHub|Enter your API base URL|Check the API base URL|Use a public HTTPS|The API hostname|Remove credentials|Provider response too large|This service does not list|No models returned|No text returned|Invalid provider response|Unable to connect to the provider)/.test(
      e.message,
    )
  )
    return e.message;
  return "Unable to reach the upstream service. Please retry.";
}
export function createHandler({ load = snapshot, transport = send } = {}) {
  const allow = limiter(),
    active = new Map();
  let running = 0;
  return async function handler(req, res) {
    const id = randomUUID();
    const base = {
      "Cache-Control": "private, no-store",
      "Content-Type": "application/json; charset=utf-8",
      "X-Request-Id": id,
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    };
    function reply(status, data, headers = {}) {
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(status, { ...base, ...headers });
      res.end(JSON.stringify(data));
    }
    function fail(status, error, headers) {
      return reply(status, { error, id }, headers);
    }
    if (req.method === "GET") return reply(200, { status: "ok", version: 5 });
    if (req.method !== "POST")
      return fail(405, "Use GET or POST.", { Allow: "GET, POST" });
    const headers = req.headers;
    if (
      headers["sec-fetch-site"] === "cross-site" ||
      (headers.origin &&
        ![
          "https://" + headers.host,
          ...(!process.env.VERCEL ? ["http://" + headers.host] : []),
        ].includes(headers.origin))
    )
      return fail(403, "Cross-site requests are disabled.");
    if (
      !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(
        headers["content-type"] || "",
      ) ||
      headers["content-encoding"]
    )
      return fail(415, "Expected an uncompressed JSON request.");
    const review = headers["x-ada-review"] === "1";
    const size = review ? 2800000 : maxInput;
    if (Number(headers["content-length"]) > size)
      return fail(413, "Request too large.");
    const ip = String(
      process.env.VERCEL
        ? headers["x-vercel-forwarded-for"] ||
            headers["x-forwarded-for"] ||
            "unknown"
        : req.socket.remoteAddress,
    )
      .split(",")[0]
      .trim()
      .slice(0, 64);
    const busy = () =>
      fail(429, "Too many requests. Please wait a minute.", {
        "Retry-After": "60",
      });
    if (!allow(ip, 1)) return busy();
    let data;
    try {
      data = await read(req, size, review);
      if (review) repository(data.context.repo);
      if (data.repo) repository(data.repo);
      if (data.cfg) {
        endpoint(data.cfg);
        if (data.action !== "models" && !validModelId(data.cfg))
          return fail(400, "Choose a chat model.");
      }
    } catch (e) {
      return e instanceof RangeError
        ? fail(413, "Request too large.")
        : fail(400, "Check the repository, provider, key and model settings.");
    }
    const { action, cfg } = data;
    const analysis = action === "discover" || action === "source";
    if (!allow(ip, analysis ? 17 : action === "snapshot" ? 9 : 1))
      return busy();
    if ((active.get(ip) || 0) >= 3 || running >= 24) return busy();
    active.set(ip, (active.get(ip) || 0) + 1);
    running++;
    const cancelled = new AbortController();
    res.once("close", () => cancelled.abort());
    const signal = AbortSignal.any([
      cancelled.signal,
      AbortSignal.timeout(
        review
          ? 105000
          : analysis
            ? 275000
            : action === "snapshot"
              ? 80000
              : 32000,
      ),
    ]);
    let heartbeat;
    const emit = (event) => {
      if (!res.destroyed && !res.writableEnded)
        res.write(JSON.stringify(event) + "\n");
    };
    const step = (task, status, stats) =>
      emit({ type: "step", task, status, stats });
    try {
      if (review) {
        const { task, context } = data;
        const raw = await transport(
          payload(cfg, "agent", context, task),
          signal,
        );
        const parsed = interpret(cfg, "agent", raw, context);
        verified(parsed, context);
        return reply(200, parsed);
      }
      if (action === "snapshot")
        return reply(200, await load(data.repo, data.token, signal));
      if (!analysis) {
        const result = await transport(payload(cfg, action), signal);
        return reply(200, interpret(cfg, action, result));
      }
      res.writeHead(200, {
        ...base,
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "X-Accel-Buffering": "no",
      });
      res.flushHeaders?.();
      step("repo", "active");
      heartbeat = setInterval(() => emit({ type: "keepalive" }), 12000);
      const snapshotData = await load(
        data.repo,
        data.token,
        AbortSignal.any([signal, AbortSignal.timeout(50000)]),
        (completed, total) => emit({ type: "files", completed, total }),
      );
      signal.throwIfAborted();
      if (
        cfg &&
        snapshotData.samples.reduce((n, f) => n + f.body.length, 0) >
          (cfg.provider === "gemini" ? 220000 : 32000)
      )
        throw Error(
          "Use the full repository workflow in ADA for multi-batch analysis.",
        );
      step("repo", "done");
      const report = await orchestrate({
        data: snapshotData,
        signal,
        step,
        model: cfg?.model ?? "",
        allowPrivate: data.allowPrivate,
        invoke: async (task, ctx, limit) => {
          const value = await transport(
            payload(cfg, "agent", ctx, task),
            limit,
          );
          return interpret(cfg, "agent", value, ctx);
        },
      });
      emit({ type: "report", report });
      res.end();
    } catch (e) {
      const error = signal.aborted
        ? "Discovery timed out. Please retry."
        : upstreamError(e);
      if (res.headersSent) {
        emit({ type: "error", error, id });
        if (!res.destroyed) res.end();
      } else
        fail(
          review && [400, 401, 402, 403, 404, 429].includes(e.status)
            ? e.status
            : 422,
          error,
        );
    } finally {
      clearInterval(heartbeat);
      running--;
      const n = active.get(ip) - 1;
      if (n) active.set(ip, n);
      else active.delete(ip);
    }
  };
}
export default createHandler();
