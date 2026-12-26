import { z } from "zod";
import { snapshot } from "../lib/github.mjs";
import { payload, interpret, providers, tasks } from "../lib/providers.mjs";
import { send } from "../lib/transport.mjs";
const config = z.object({
  provider: z.enum(Object.keys(providers)),
  key: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .regex(/^[!-~]+$/),
  model: z.string().max(250),
  url: z.string().max(500),
});
const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("snapshot"),
    repo: z.string().max(300),
    token: z
      .string()
      .max(512)
      .regex(/^[!-~]*$/),
  }),
  z.object({ action: z.enum(["models", "test"]), cfg: config }),
  z.object({
    action: z.literal("agent"),
    cfg: config,
    task: z.enum(Object.keys(tasks)),
    context: z.object({
      repo: z.string().max(150),
      inventory: z.array(z.string().max(240)).max(180),
      excerpts: z
        .array(
          z.object({ path: z.string().max(240), text: z.string().max(5000) }),
        )
        .max(24),
      notes: z.string().max(14000),
    }),
  }),
]);
const limits = new Map();
function allow(ip, weight) {
  const now = Date.now();
  if (limits.size > 5000)
    for (const [k, v] of limits) if (v.until < now) limits.delete(k);
  const item = limits.get(ip);
  if (!item || item.until <= now) {
    if (limits.size > 10000) return false;
    limits.set(ip, { until: now + 60000, cost: weight });
    return true;
  }
  return (item.cost += weight) <= 72;
}
async function read(req) {
  let data = req.body;
  if (!data) {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      if ((size += c.length) > 150000) throw Error("Request too large.");
      chunks.push(c);
    }
    data = Buffer.concat(chunks).toString();
  }
  try {
    if (typeof data === "string") data = JSON.parse(data);
    if (JSON.stringify(data).length > 150000) return null;
    return schema.parse(data);
  } catch {
    return null;
  }
}
export default async function handler(req, res) {
  function reply(status, data) {
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(JSON.stringify(data));
  }
  if (req.method === "GET") return reply(200, { status: "ok", version: 4 });
  if (
    req.method !== "POST" ||
    !req.headers["content-type"]?.startsWith("application/json")
  )
    return reply(400, { error: "Expected a JSON POST." });
  if (
    req.headers["sec-fetch-site"] === "cross-site" ||
    (req.headers.origin &&
      req.headers.origin.split("/")[2] !== req.headers.host)
  )
    return reply(403, { error: "Cross-site requests are disabled." });
  const cancelled = new AbortController();
  res.on("close", () => cancelled.abort());
  const signal = AbortSignal.any([
    cancelled.signal,
    AbortSignal.timeout(95000),
  ]);
  try {
    const data = await read(req);
    if (!data)
      return reply(400, {
        error: "Check your repository, key and model settings.",
      });
    const { action, cfg, context, task } = data;
    const ip = process.env.VERCEL
      ? req.headers["x-vercel-forwarded-for"] || req.headers["x-forwarded-for"]
      : req.socket.remoteAddress;
    if (!allow(ip, action === "snapshot" ? 10 : 2))
      return reply(429, { error: "Too many requests. Please wait a minute." });
    if (action === "snapshot")
      return reply(200, await snapshot(data.repo, data.token, signal));
    if (action !== "models" && !cfg.model.trim())
      return reply(400, { error: "Choose a model." });
    const request = payload(cfg, action, context, task);
    const result = await send(request, signal);
    return reply(200, interpret(cfg, action, result, context));
  } catch (e) {
    const message = signal.aborted
      ? "Discovery timed out. Retry with a smaller repository or faster model."
      : e.constructor === Error &&
          !/fetch failed|Invalid URL|network/i.test(e.message)
        ? e.message
        : "Unable to reach the upstream service. Please retry.";
    if (!res.destroyed) reply(422, { error: message });
  }
}
