import type { Report, Settings } from "./engine";
export type Decision = { go: boolean; save?: boolean };
export type RequestInfo =
  | {
      kind: "plan";
      files: number;
      protected: number;
      bytes: number;
      passes: number;
      commit: string;
      private: boolean;
      local: boolean;
    }
  | { kind: "retry"; batch: number; message: string };
export type Question = { info: RequestInfo; answer: (reply: Decision) => void };
export function discover(
  repo: string,
  settings: Settings,
  signal: AbortSignal,
  step: (id: string, status: string, stats?: { label: string }) => void,
  ask: (prompt: Question | null) => void,
): Promise<Report> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL("./full.worker.mjs", import.meta.url), {
      type: "module",
    });
    function stop() {
      worker.terminate();
      signal.removeEventListener("abort", cancel);
      ask(null);
    }
    function cancel() {
      stop();
      reject(signal.reason);
    }
    signal.addEventListener("abort", cancel, { once: true });
    worker.onerror = () => {
      stop();
      reject(Error("The analysis worker stopped. Reload ADA and retry."));
    };
    worker.onmessage = ({ data }) => {
      switch (data.type) {
        case "step":
          step(data.id, data.status, data.stats);
          break;
        case "prompt":
          ask({
            info: data.prompt,
            answer: (reply) => {
              ask(null);
              worker.postMessage(reply);
            },
          });
          break;
        case "report":
          stop();
          resolve(data.report);
          break;
        case "error":
          stop();
          reject(Error(data.error));
          break;
      }
    };
    worker.postMessage({ repo, settings });
  });
}
