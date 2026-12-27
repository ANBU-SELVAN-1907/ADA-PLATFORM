import { useEffect, useRef, useState } from "react";
import {
  Activity,
  Boxes,
  BookOpen,
  Check,
  CircleAlert,
  CodeXml,
  GitFork,
  Layers,
  Network,
  Package,
  Database,
  Server,
  ShieldCheck,
  X,
} from "lucide-react";
import { Orbit } from "./Orbit";
import { agentOrder as stages } from "../lib/orchestrator.mjs";
import { Terrain } from "./Terrain";

const labels = [
  "Technology stack",
  "Dependencies",
  "Infrastructure",
  "Developer experience",
  "Architecture",
  "Source walkthrough",
  "Interfaces & flows",
  "Data lifecycle",
  "Security & trust",
  "Observability",
];
const notes = [
  "Identifying languages, frameworks and build tools.",
  "Connecting packages to their consumers.",
  "Reading deployment definitions and CI workflows.",
  "Reviewing setup, test entry points and documentation.",
  "Connecting entry points, modules and responsibilities.",
  "Tracing functions, branches and side effects in the source.",
  "Following request paths and interface contracts.",
  "Following field validation, transformations and storage.",
  "Reviewing controls and sensitive data boundaries.",
  "Locating health checks, logs and telemetry references.",
];
const icons = [
  Layers,
  Package,
  Server,
  BookOpen,
  Boxes,
  CodeXml,
  GitFork,
  Database,
  ShieldCheck,
  Activity,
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
function Gauge({
  count,
  states,
  highlight,
}: {
  count: number;
  states: string[];
  highlight: number;
}) {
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
      aria-label="Review progress"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(count * 10)}
    >
      <Orbit states={states} highlight={highlight} />
      <div aria-hidden="true" className="dial-label">
        <div>
          <span ref={value}>0</span>
          <sup>%</sup>
        </div>
        <span className="mono">REVIEWED</span>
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
  const [hover, select] = useState(-1);
  const mapping = !ready && (steps.repo !== "done" || !!steps.loading);
  const synthesis = done === 10 && !ready;
  const at =
    hover >= 0
      ? hover
      : Math.max(
          0,
          stages.indexOf(
            active.at(-1) ?? stages.find((id) => !steps[id]) ?? "telemetry",
          ),
        );
  const fallback = [...stages, "overview"].filter(
    (id) => steps[id] === "fallback",
  ).length;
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
              {ready
                ? "Report ready"
                : !mapping && !synthesis && steps.batch
                  ? steps.batch
                  : "Live discovery"}
            </div>
            <h1 tabIndex={-1} ref={title} title={slug}>
              {slug.split("/")[1]}
            </h1>
            <div className="pipe-repo">
              {slug.split("/")[0]} <span>/</span> {model || "Source analysis"}
            </div>
            <Gauge
              count={
                ready || synthesis
                  ? 10
                  : steps.progress
                    ? Number(steps.progress) / 10
                    : done
              }
              states={stages.map(
                (id) => steps[id] ?? (ready ? "done" : "queued"),
              )}
              highlight={hover}
            />
            <div className="pipe-message" role="status">
              <div key={ready ? -1 : mapping ? -2 : synthesis ? -3 : at}>
                <h2>
                  {ready
                    ? "Discovery complete"
                    : mapping
                      ? "Repository mapping"
                      : synthesis
                        ? "Report synthesis"
                        : labels[at]}
                </h2>
                <p>
                  {ready
                    ? fallback
                      ? fallback + " sections have incomplete AI coverage."
                      : "Your report is ready to review."
                    : mapping
                      ? steps.files ||
                        "Pinning the revision and reading selected files from GitHub."
                      : synthesis
                        ? "Reconciling evidence and preparing the engineering handoff."
                        : hover >= 0
                          ? (steps[stages[at]] === "active"
                              ? "Running"
                              : steps[stages[at]] === "done"
                                ? "Complete"
                                : steps[stages[at]] === "fallback"
                                  ? "Incomplete"
                                  : "Queued") +
                            " · " +
                            notes[at]
                          : notes[at]}
                </p>
              </div>
            </div>
          </div>
          <section className="pipe-list" aria-label="Discovery stages">
            <div className="row apart mono pipe-key">
              <span>{model ? "10 specialists" : "10 source checks"}</span>
              <span>
                {ready
                  ? "Complete"
                  : synthesis
                    ? "Synthesizing"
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
                    onPointerEnter={() => select(i)}
                    onPointerLeave={() => select(-1)}
                    onFocus={() => select(i)}
                    onBlur={() => select(-1)}
                    tabIndex={0}
                    aria-label={labels[i] + ", " + state + ", " + notes[i]}
                    data-state={state}
                    aria-current={isActive ? "step" : undefined}
                    style={{ "--i": i } as React.CSSProperties}
                  >
                    <span className="mono seq">{num(i + 1)}</span>
                    <span className="pipe-icon">
                      <Icon />
                    </span>
                    <span className="pipe-name">{labels[i]}</span>
                    {steps[id + "Info"] && (
                      <span className="pipe-info mono">
                        {steps[id + "Info"]}
                      </span>
                    )}
                    <span className="pipe-status">
                      {state === "read" ? (
                        "Read"
                      ) : state === "paused" ? (
                        "Paused"
                      ) : state === "done" ? (
                        <>
                          <Check />
                          Done
                        </>
                      ) : state === "fallback" ? (
                        <>
                          <CircleAlert />
                          Incomplete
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
          <span>
            {ready
              ? "Opening report…"
              : steps.storage ||
                steps.wait ||
                steps.files ||
                "Keep this tab open"}
          </span>
        </div>
      </div>
    </main>
  );
}
