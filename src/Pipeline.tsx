import { useEffect, useRef, useState } from "react";
import {
  Activity,
  Boxes,
  BookOpen,
  Check,
  CircleAlert,
  FileCheck2,
  GitFork,
  Layers,
  Network,
  Package,
  Radar,
  Server,
  ShieldCheck,
  X,
} from "lucide-react";
import { pipelineOrder } from "../lib/orchestrator.mjs";
import { Terrain } from "./Terrain";

const stages = ["repo", ...pipelineOrder];
const labels = [
  "Repository mapping",
  "Technology stack",
  "Dependencies & data",
  "Infrastructure",
  "Developer experience",
  "Architecture",
  "Security & trust",
  "Interfaces & flows",
  "Observability",
  "Report synthesis",
];
const notes = [
  "Pinning the revision and reading selected files from GitHub.",
  "Identifying languages, frameworks and build tools.",
  "Mapping package declarations, data stores and external services.",
  "Reading deployment definitions and CI workflows.",
  "Reviewing setup, test entry points and documentation.",
  "Connecting entry points, modules and responsibilities.",
  "Reviewing declared controls and boundaries for sensitive data.",
  "Following request paths and interface contracts.",
  "Locating health checks, logs and telemetry references.",
  "Combining the evidence and preparing the engineering handoff.",
];
const icons = [
  Radar,
  Layers,
  Package,
  Server,
  BookOpen,
  Boxes,
  ShieldCheck,
  GitFork,
  Activity,
  FileCheck2,
];
const num = (n: number) => String(n).padStart(2, "0");
function Clock() {
  const [elapsed, set] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const id = setInterval(
      () => set(Math.floor((performance.now() - start) / 1000)),
      1000,
    );
    return () => clearInterval(id);
  }, []);
  return (
    <time className="mono">
      {num(Math.floor(elapsed / 60))}:{num(elapsed % 60)}
    </time>
  );
}
function Gauge({ count }: { count: number }) {
  const value = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = value.current!,
      begin = Number(node.textContent),
      end = count * 10;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      node.textContent = String(end);
      return;
    }
    let raf = 0;
    const start = performance.now();
    function frame(now: number) {
      const p = Math.min(1, (now - start) / 520);
      node.textContent = String(
        Math.round(begin + (end - begin) * (1 - (1 - p) ** 3)),
      );
      if (p < 1) raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [count]);
  return (
    <div
      className="dial"
      role="progressbar"
      aria-label="Completed stages"
      aria-valuemin={0}
      aria-valuemax={10}
      aria-valuenow={count}
    >
      <svg viewBox="0 0 320 320" aria-hidden="true">
        <circle
          cx="160"
          cy="160"
          r="148"
          fill="none"
          stroke="#899789"
          strokeOpacity=".22"
        />
        {Array.from({ length: 100 }, (_, i) => (
          <path
            key={i}
            d={i % 10 ? "M160 16v5" : "M160 13v11"}
            stroke={i < count * 10 ? "#ade34b" : i % 10 ? "#465148" : "#909c93"}
            strokeWidth={i % 10 ? 1 : 2}
            transform={"rotate(" + i * 3.6 + " 160 160)"}
          />
        ))}
        <g fill="none" transform="rotate(-90 160 160)" strokeWidth="5">
          <circle
            cx="160"
            cy="160"
            r="130"
            stroke="#313b33"
            pathLength={100}
            strokeDasharray="9.6 .4"
          />
          <circle
            className="meter"
            cx="160"
            cy="160"
            r="130"
            pathLength={100}
            stroke="#a4db3a"
            strokeDasharray="100"
            strokeDashoffset={100 - count * 10}
          />
        </g>
        <circle className="satellite" cx="160" cy="12" r="3" fill="#bcf667" />
      </svg>
      <div aria-hidden="true" className="dial-label">
        <div>
          <span ref={value}>0</span>
          <sup>%</sup>
        </div>
        <span className="mono">{num(count)} / 10 COMPLETE</span>
      </div>
    </div>
  );
}
export function Pipeline({
  slug,
  model,
  steps,
  back,
  ready,
}: {
  slug: string;
  model: string;
  steps: Record<string, string>;
  back: () => void;
  ready: boolean;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);
  const done = stages.filter((id) =>
    ["done", "fallback"].includes(steps[id]),
  ).length;
  const active = stages.filter((id) => steps[id] === "active");
  const at = Math.max(
    0,
    stages.indexOf(
      active.at(-1) ?? stages.find((id) => !steps[id]) ?? "overview",
    ),
  );
  const fallback = stages.filter((id) => steps[id] === "fallback").length;
  return (
    <main className={"pipeline" + (ready ? " complete" : "")}>
      <Terrain dark green />
      <div className="pipeline-shell">
        <div className="pipeline-top row apart">
          <div className="row pipe-brand">
            <img src="/ada.svg" alt="" />
            ADA
            <span /> <b className="mono">DISCOVERY</b>
          </div>
          <div className="row">
            <Clock />
            {!ready && (
              <button className="pipe-cancel row" onClick={back}>
                <X /> Cancel
              </button>
            )}
          </div>
        </div>
        <div className="pipe-main">
          <div className="pipe-lead">
            <div className="mono pipe-caption">
              <span />
              {ready ? "Report ready" : "Live discovery"}
            </div>
            <h1 tabIndex={-1} ref={title} title={slug}>
              {slug.split("/")[1]}
            </h1>
            <div className="pipe-repo">
              {slug.split("/")[0]} <span>/</span> {model || "Source analysis"}
            </div>
            <Gauge count={ready ? 10 : done} />
            <div className="pipe-message" role="status">
              <div key={ready ? -1 : at}>
                <h2>{ready ? "Discovery complete" : labels[at]}</h2>
                <p>
                  {ready
                    ? fallback
                      ? fallback + " sections used source analysis."
                      : "Your report is ready to review."
                    : at === 0 && steps.files
                      ? steps.files
                      : notes[at]}
                </p>
              </div>
            </div>
          </div>
          <section className="pipe-list" aria-label="Discovery stages">
            <div className="row apart mono pipe-key">
              <span>Pipeline</span>
              <span>
                {ready
                  ? "Complete"
                  : active.length > 1
                    ? active.length + " running in parallel"
                    : active.length
                      ? "1 running"
                      : "Preparing"}
              </span>
            </div>
            <ol>
              {stages.map((id, i) => {
                const Icon = icons[i],
                  state = steps[id] || (ready ? "done" : "queued"),
                  isActive = state === "active";
                return (
                  <li
                    key={id}
                    data-state={state}
                    aria-current={isActive ? "step" : undefined}
                    style={{ "--i": i } as React.CSSProperties}
                  >
                    <span className="mono seq">{num(i + 1)}</span>
                    <span className="pipe-icon">
                      <Icon />
                    </span>
                    <span className="pipe-name">{labels[i]}</span>
                    <span className="pipe-status">
                      {state === "done" ? (
                        <>
                          <Check />
                          Done
                        </>
                      ) : state === "fallback" ? (
                        <>
                          <CircleAlert />
                          Source only
                        </>
                      ) : isActive ? (
                        <>
                          <span className="bars">
                            <b />
                            <b />
                            <b />
                          </span>
                          Running
                        </>
                      ) : (
                        "Queued"
                      )}
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>
        </div>
        <div className="pipe-foot row apart">
          <span className="row">
            <Network /> {model ? "Multi-agent analysis" : "Source analysis"}
          </span>
          <span>{ready ? "Opening report…" : "Keep this tab open"}</span>
        </div>
      </div>
    </main>
  );
}
