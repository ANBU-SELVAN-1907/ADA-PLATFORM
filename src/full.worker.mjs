import { openRepo } from "../lib/corpus.mjs";
import { sizing, fullRun } from "../lib/full.mjs";
import { isLocal } from "../lib/providers.mjs";
import { modelCall } from "./engine";
const signal = new AbortController().signal;
const step = (id, status, stats) =>
  postMessage({ type: "step", id, status, stats });
function ask(prompt) {
  return new Promise((resolve) => {
    self.onmessage = (e) => resolve(e.data);
    postMessage({ type: "prompt", prompt });
  });
}

// Opt-in public-repo checkpoints. Cache only sanitized results, never input,
// tokens, request bodies, or raw responses. Invalidated by commit and model.
async function checkpoints(meta, cfg, width) {
  const prefix = JSON.stringify([
    1,
    meta.slug,
    meta.commit,
    cfg.provider,
    cfg.url,
    cfg.model,
    width,
  ]);
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open("ada-public-progress", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("reviews");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(
        Error(
          "Browser storage unavailable. Turn off saved progress and retry.",
        ),
      );
  });
  const store = () =>
    db.transaction("reviews", "readwrite").objectStore("reviews");
  const request = (op) =>
    new Promise((resolve, reject) => {
      op.onsuccess = () => resolve(op.result);
      op.onerror = () => reject(op.error);
    });
  const keys = IDBKeyRange.bound(prefix + "/", prefix + "/\uffff");
  const cutoff = Date.now() - 86400000;
  const cleanup = store().openCursor();
  cleanup.onsuccess = () => {
    const c = cleanup.result;
    if (c) {
      if (c.value.date < cutoff) c.delete();
      c.continue();
    }
  };
  return {
    async get(k) {
      const item = await request(store().get(prefix + "/" + k));
      return item?.date > cutoff ? item.result : undefined;
    },
    async put(k, result) {
      await request(
        store().put({ date: Date.now(), result }, prefix + "/" + k),
      );
    },
    async clear() {
      await request(store().delete(keys));
    },
  };
}
async function start({ repo: input, settings }) {
  const { cfg, enabled, token, allowPrivate } = settings;
  const repo = await openRepo(input, token, signal);
  const { meta, files } = repo;
  if (enabled && meta.private && !allowPrivate)
    throw Error(
      "Enable private code sharing in GitHub access or switch off AI analysis.",
    );
  const layout = sizing(files, cfg.provider, enabled);
  let cache;
  if (enabled && layout.expected) {
    const reply = await ask({
      kind: "plan",
      files: files.length,
      protected: layout.excluded.length,
      bytes: layout.bytes,
      passes: layout.expected,
      commit: meta.commit,
      private: meta.private,
      local: isLocal(cfg),
    });
    if (!reply.go) throw Error("Analysis cancelled.");
    if (reply.save && !meta.private)
      cache = await checkpoints(meta, cfg, layout.width);
  }
  let pending;
  function pause(message, batch) {
    if (!pending)
      pending = ask({ kind: "retry", message, batch })
        .then((r) => r.go)
        .finally(() => {
          pending = null;
        });
    return pending;
  }
  let blockedUntil = 0;
  const requests = [];
  async function invoke(task, context, signal) {
    if (isLocal(cfg)) return modelCall(cfg, "agent", signal, task, context);
    while (true) {
      const now = Date.now();
      while (requests.length && requests[0] + 60500 <= now) requests.shift();
      if (now >= blockedUntil && requests.length < 30) {
        requests.push(now);
        break;
      }
      const ms = Math.max(
        blockedUntil - now,
        requests.length >= 30 ? requests[0] + 60500 - now : 0,
      );
      step("wait", "Rate limit · resuming in " + Math.ceil(ms / 1000) + "s");
      await new Promise((r) => setTimeout(r, Math.min(ms, 1000)));
    }
    step("wait", "");
    const res = await fetch("/api/discovery", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-ADA-Review": "1" },
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(115000),
      body: JSON.stringify({ action: "review", task, context, cfg }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      if (res.status === 429) blockedUntil = Date.now() + 61000;
      throw Object.assign(Error("Model request failed"), {
        status: res.status,
        userMessage: data?.error,
      });
    }
    return data;
  }
  const report = await fullRun({
    repo,
    layout,
    model: enabled ? cfg.model : "",
    allowPrivate,
    invoke,
    signal,
    step,
    pause,
    cache,
  });
  postMessage({ type: "report", report });
}
self.onmessage = (e) => {
  self.onmessage = null;
  start(e.data).catch((err) =>
    postMessage({
      type: "error",
      error:
        err instanceof TypeError
          ? "Unable to reach GitHub or the model. Check your connection and try again."
          : err.message,
    }),
  );
};
