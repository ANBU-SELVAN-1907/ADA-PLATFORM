import { discover, type Question } from "./run";
import { ReviewPlan } from "./ReviewPlan";
import { Handoff } from "./Handoff";
import { Downloads } from "./Downloads";
import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUpRight,
  ArrowRight,
  ArrowDown,
  ArrowLeft,
  Sun,
  Moon,
  History,
  SlidersHorizontal,
  Check,
  GitBranch,
  Copy,
  Link2,
  Trash2,
  ShieldCheck,
  BookOpen,
  Layers,
  ScanLine,
  Settings2,
  Mail,
} from "lucide-react";
import { repository } from "../lib/github.mjs";

import {
  message,
  mix,
  source,
  scope,
  type Report,
  type Settings,
} from "./engine";
import { Modal, Preferences } from "./Settings";
import { Pipeline } from "./Pipeline";
import { scrollPage } from "./scroll";
import { Terrain } from "./Terrain";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./style.css";
import "./motion.css";
import "./pipeline.css";
import { Motion, switchTheme } from "./Motion";

function Github() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.82-.26.82-.58v-2.24c-3.34.73-4.04-1.42-4.04-1.42-.55-1.39-1.34-1.76-1.34-1.76-1.09-.75.08-.73.08-.73 1.2.09 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.5.99.11-.78.42-1.3.76-1.6-2.66-.3-5.46-1.33-5.46-5.93 0-1.31.47-2.38 1.24-3.22-.13-.3-.54-1.52.11-3.17 0 0 1.01-.33 3.3 1.23a11.4 11.4 0 0 1 6.02 0c2.29-1.56 3.3-1.23 3.3-1.23.65 1.65.24 2.87.11 3.17.77.84 1.24 1.91 1.24 3.22 0 4.61-2.81 5.63-5.48 5.93.43.37.81 1.1.81 2.23v3.29c0 .32.22.69.83.57A12 12 0 0 0 12 .3Z" />
    </svg>
  );
}
const examples = ["vercel/next.js", "fastapi/fastapi", "expressjs/express"];
const initial: Settings = {
  cfg: { provider: "openai", url: "", key: "", model: "" },
  enabled: false,
  token: "",
};
function stored(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function store(key: string, val: string) {
  try {
    localStorage.setItem(key, val);
  } catch {
    /* Storage may be disabled. */
  }
}
function number(i: number) {
  return String(i + 1).padStart(2, "0");
}
function Brand() {
  return (
    <span className="brand">
      <img src="/ada.svg" alt="" />
      ADA
    </span>
  );
}
function Workflow() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const reveal = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) e.target.classList.add("visible");
      },
      { threshold: 0.1 },
    );
    ref.current
      ?.querySelectorAll("article")
      .forEach((el) => reveal.observe(el));
    return () => reveal.disconnect();
  }, []);
  return (
    <section id="workflow" ref={ref} className="workflow wrap">
      <div className="eyebrow">
        <i />
        How it works
      </div>
      <h2>
        From source to report<span>.</span>
      </h2>
      <div className="columns">
        {[
          {
            Icon: ScanLine,
            title: "Map the repository",
            copy: "Paste a GitHub URL. ADA pins the default branch to one commit, indexes the full tree and reads every available text file.",
          },
          {
            Icon: Layers,
            title: "Trace the architecture",
            copy: "Run a source scan without a key, or connect a model for ten independent specialist reviews and an executive synthesis.",
          },
          {
            Icon: BookOpen,
            title: "Take the findings with you",
            copy: "Check the evidence against GitHub, then share a formatted PDF, edit the Word document or export structured JSON.",
          },
        ].map(({ Icon, title, copy }, i) => (
          <article style={{ transitionDelay: i * 90 + "ms" }} key={title}>
            <div className="row apart">
              <Icon />
              <span className="mono">{number(i)}</span>
            </div>
            <h3>{title}</h3>
            <p>{copy}</p>
          </article>
        ))}
      </div>
      <div className="privacy">
        <ShieldCheck />
        <p>
          Keys stay in memory until you clear them or reload. AI analysis sends
          all readable text to your provider after redaction. Saving public
          review progress on this device is optional.
        </p>
      </div>
    </section>
  );
}
function Footer({ home }: { home: boolean }) {
  return (
    <footer className="wrap site-footer">
      <div className="row apart">
        <Brand />
        <button
          className="textButton"
          onClick={() => {
            scrollPage();
            if (location.hash === "#workflow")
              window.history.replaceState(
                null,
                "",
                location.pathname + location.search,
              );
          }}
        >
          {home ? "Back to discovery" : "Back to top"}{" "}
          <ArrowUpRight aria-hidden="true" />
        </button>
      </div>
      <div className="creator">
        <div className="creator-bio">
          <div className="eyebrow">
            <i aria-hidden="true" />
            Designed &amp; built by
          </div>
          <h2>
            <a
              href="https://anbu-portfolio-seven.vercel.app/"
              target="_blank"
              rel="noopener noreferrer"
              title="View Anbu’s portfolio"
            >
              Anbu Selvan T <ArrowUpRight aria-hidden="true" />
            </a>
          </h2>
          <p>
            I study AI and Data Science at HITS in Chennai. I build AI agents,
            offline voice assistants and TinyML systems for connected sensors.
          </p>
        </div>
        <address aria-label="Contact Anbu Selvan T">
          <a className="row creator-mail" href="mailto:anbu.t80555@gmail.com">
            <Mail aria-hidden="true" />
            anbu.t80555@gmail.com
          </a>
          <div className="row creator-social">
            <a
              className="row"
              href="https://github.com/ANBU-SELVAN-1907"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Github />
              GitHub
            </a>
            <a
              className="row"
              href="https://www.linkedin.com/in/anbu-selvan-t"
              target="_blank"
              rel="noopener noreferrer"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
                <path
                  fillRule="evenodd"
                  d="M3 1h18a2 2 0 0 1 2 2v18a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2Zm1.4 8.3v10.2h3.2V9.3H4.4ZM6 4.2a1.85 1.85 0 1 0 0 3.7 1.85 1.85 0 0 0 0-3.7Zm4 5.1v10.2h3.2v-5c0-1.5.3-2.6 1.9-2.6 1.5 0 1.7 1.1 1.7 2.6v5H20v-5.7c0-2.8-.6-4.8-3.8-4.8-1.6 0-2.6.8-3.1 1.6V9.3H10Z"
                />
              </svg>
              LinkedIn
            </a>
          </div>
        </address>
      </div>
    </footer>
  );
}
function Pages<T>({
  rows,
  render,
}: {
  rows: T[];
  render: (item: T, index: number) => React.ReactNode;
}) {
  const [page, set] = useState(0);
  const start = page * 100;
  return (
    <>
      {rows.length > 100 && (
        <div className="row apart">
          <button
            type="button"
            className="textButton"
            disabled={!page}
            onClick={() => set(page - 1)}
          >
            Previous
          </button>
          <span>
            {start + 1}–{Math.min(start + 100, rows.length)} / {rows.length}
          </span>
          <button
            type="button"
            className="textButton"
            disabled={start + 100 >= rows.length}
            onClick={() => set(page + 1)}
          >
            Next
          </button>
        </div>
      )}
      {rows.slice(start, start + 100).map((item, i) => render(item, start + i))}
    </>
  );
}
function Results({ r, back }: { r: Report; back: () => void }) {
  const [index, select] = useState(0),
    [error, setError] = useState(""),
    [copied, copy] = useState(false);
  const section = r.sections[index],
    failures = r.sections.filter((s) => s.error);
  function jump(i: number) {
    select(i);
    copy(false);
    requestAnimationFrame(() => {
      const reader = document.getElementById("reading");
      if (reader) scrollPage(reader);
    });
  }
  return (
    <main className="wrap results enter">
      <button className="textButton" onClick={back}>
        <ArrowLeft />
        New discovery
      </button>
      <div className="row apart reportTitle">
        <div>
          <div className="eyebrow">
            <i />
            Discovery report
          </div>
          <h1>{r.slug}</h1>
          <div className="row muted mono">
            <GitBranch />
            {r.branch} · {r.commit.slice(0, 8)} · {r.date.slice(0, 10)}
          </div>
        </div>
        <Downloads r={r} />
      </div>
      <p className="coverage">{scope(r)}</p>
      {r.coverage && (
        <details className="source-ledger">
          <summary>
            Coverage by batch · {r.calls} model requests · {r.coverage.restored}{" "}
            restored
          </summary>
          {r.coverage.batches.map((b) => (
            <p key={b.pass}>
              Batch {b.pass} · {b.ranges.length} file segments{" "}
              {r.model ? " · " + b.completed.length + " of 10 specialists" : ""}
            </p>
          ))}
          {r.coverage.exceptions.map((e, i) => (
            <p key={i}>
              {e.path} · {e.reason}
            </p>
          ))}
          {r.coverage.receipts
            .filter((f) => f.redacted)
            .map((f) => (
              <p key={f.path}>{f.path} · Redacted</p>
            ))}
        </details>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {failures.length > 0 && (
        <p role="alert" className="warning">
          {failures.length} of {r.sections.length} sections have incomplete AI
          coverage. {failures[0].error}
        </p>
      )}
      <Handoff r={r} />
      <div className="reader" id="reading">
        <aside aria-label="Report sections">
          {r.sections.map((s, i) => (
            <button
              key={s.id}
              aria-current={index === i ? "page" : undefined}
              onClick={() => jump(i)}
            >
              <span className="mono">{number(i)}</span>
              {s.title}
            </button>
          ))}
        </aside>
        <select
          aria-label="Report section"
          value={index}
          onChange={(e) => jump(+e.target.value)}
        >
          {r.sections.map((s, i) => (
            <option value={i} key={s.id}>
              {number(i)} / {s.title}
            </option>
          ))}
        </select>
        <article className="reading enter" key={index}>
          <div className="row apart">
            <div className="eyebrow">
              {number(index)} /{" "}
              {section.error && section.ai
                ? "Partial AI coverage"
                : section.ai
                  ? "AI analysis"
                  : "Source analysis"}
            </div>
            <button
              className="textButton"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(section.summary);
                  copy(true);
                } catch {
                  setError(
                    "Clipboard unavailable. Select the text to copy it.",
                  );
                }
              }}
            >
              {copied ? <Check /> : <Copy />}
              {copied ? "Copied" : "Copy summary"}
            </button>
          </div>
          <h2>{section.title}</h2>
          <p>{section.summary}</p>
          <details className="source-ledger" hidden={!section.windows?.length}>
            <summary>
              Model input · {section.windows?.length} segments ·{" "}
              {((section.durationMs ?? 0) / 1000).toFixed(1)}s
            </summary>
            <Pages
              rows={section.windows ?? []}
              render={(w, i) => (
                <a
                  key={w.path + i}
                  href={source(r, w.path, w.startLine) + "-L" + w.endLine}
                  target="_blank"
                  rel="noreferrer"
                >
                  {w.path} · L{w.startLine}–{w.endLine}
                </a>
              )}
            />
          </details>
          {section.passes && section.passes.length > 1 && (
            <details className="source-ledger">
              <summary>
                Review history · {section.passes.length} batches
              </summary>
              {section.passes.map((p) => (
                <p key={p.pass}>
                  <b>Batch {p.pass}</b> {p.summary}
                </p>
              ))}
            </details>
          )}
          {section.id === "code" && r.modules?.length ? (
            <div className="module-map">
              <h3>Source index</h3>
              <p>
                Open a file to see declaration candidates and local imports at
                this revision. The order follows imports from likely entry
                points.
              </p>
              <Pages
                rows={r.modules ?? []}
                render={(m) => (
                  <details key={m.path} className="source-ledger">
                    <summary>
                      {m.path} {m.entry ? " · Entry candidate" : ""}{" "}
                      {m.clipped ? " · Partial" : ""}
                    </summary>
                    <a
                      href={source(r, m.path)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View source ↗
                    </a>
                    {m.symbols.map((x) => (
                      <a
                        key={x.line}
                        target="_blank"
                        rel="noreferrer"
                        href={source(r, m.path, x.line)}
                      >
                        L{x.line} · {x.name}
                      </a>
                    ))}
                    {m.imports.map((x) => (
                      <div key={x.target}>
                        <a
                          href={source(r, m.path, x.line)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          L{x.line} imports
                        </a>{" "}
                        →{" "}
                        <a
                          href={source(r, x.target)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {x.target}
                        </a>
                      </div>
                    ))}
                  </details>
                )}
              />
            </div>
          ) : null}
          {!index && mix(r).length > 0 && (
            <div className="languages">
              <div className="eyebrow">Source files by language</div>
              <div className="bar">
                {mix(r).map((m) => (
                  <div
                    key={m.name}
                    style={{ width: m.share * 100 + "%", background: m.color }}
                  />
                ))}
              </div>
              <div className="row">
                {mix(r).map((m) => (
                  <span className="row" key={m.name}>
                    <i style={{ background: m.color, boxShadow: "none" }} />
                    {m.name} · {m.count}
                  </span>
                ))}
              </div>
            </div>
          )}
          <Pages
            rows={section.findings ?? []}
            render={(f, i) => (
              <div className="finding" key={i}>
                <h3>{f.title}</h3>
                <p>{f.detail}</p>
                <p>
                  <b>Next step</b> {f.action}
                </p>
                {f.test && (
                  <p>
                    <b>Acceptance test</b> {f.test}
                  </p>
                )}
                <a
                  href={source(r, f.source, f.line)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {f.source}
                  {f.line ? " L" + f.line : ""} ↗
                </a>
              </div>
            )}
          />
          <h3>Repository evidence</h3>
          {section.items.length ? (
            <table>
              <thead>
                <tr>
                  {[...section.head, ...(index ? ["Source"] : [])].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {section.items.map((row, i) => (
                  <tr key={i}>
                    {row.map((v, k) => (
                      <td key={k}>
                        {k === 2 ? (
                          <a
                            href={source(r, v)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {v} ↗
                          </a>
                        ) : (
                          v
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted">No matching evidence in the reviewed text.</p>
          )}
          {section.count > section.items.length && (
            <small>
              Showing {section.items.length} of {section.count} references.
            </small>
          )}
          <div className="next">
            <b>Recommended check</b>
            <p>{section.next}</p>
          </div>
          {!index && (
            <details>
              <summary>
                <Link2 />
                Text files ({r.samples.length})
              </summary>
              <Pages
                rows={r.samples ?? []}
                render={(p) => (
                  <a
                    className="source"
                    key={p}
                    href={source(r, p)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {p} ↗
                  </a>
                )}
              />
            </details>
          )}
          {index < r.sections.length - 1 && (
            <button className="textButton" onClick={() => jump(index + 1)}>
              Next · {r.sections[index + 1].title}
              <ArrowRight />
            </button>
          )}
        </article>
      </div>
    </main>
  );
}
function App() {
  const [settings, save] = useState(initial),
    [modal, show] = useState(""),
    [repo, change] = useState(""),
    [error, warn] = useState(""),
    [dark, theme] = useState(stored("ada-theme") === "dark");
  const [history, remember] = useState<string[]>(() => {
    try {
      return (JSON.parse(stored("ada-history") || "[]") as string[]).map(
        repository,
      );
    } catch {
      return [];
    }
  });
  const [question, ask] = useState<Question | null>(null);
  const [running, run] = useState(false),
    [ready, finish] = useState(false),
    [report, setReport] = useState<Report | null>(null),
    [steps, mark] = useState<Record<string, string>>({});
  const active = useRef<AbortController | null>(null),
    entry = useRef<HTMLInputElement>(null);
  const home = !running && !report;
  function top() {
    scrollPage(0, true);
  }
  function back() {
    active.current?.abort();
    active.current = null;
    run(false);
    setReport(null);
    warn("");
    top();
  }
  function choose(s: string) {
    show("");
    back();
    change("https://github.com/" + s);
    requestAnimationFrame(() => entry.current?.focus());
  }
  function recent(items: string[]) {
    remember(items);
    store("ada-history", JSON.stringify(items));
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        !modal &&
        home &&
        e.key === "/" &&
        document.activeElement !== entry.current
      ) {
        e.preventDefault();
        entry.current?.focus();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [home, modal]);
  useEffect(() => {
    if (!running) return;
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [running]);
  async function start() {
    if (running) return;
    try {
      repository(repo);
    } catch (e) {
      warn(message(e));
      entry.current?.focus();
      return;
    }
    if (!navigator.onLine) {
      warn("You’re offline. Reconnect to reach GitHub.");
      return;
    }
    warn("");
    finish(false);
    mark({ repo: "active" });
    run(true);
    top();
    const controller = (active.current = new AbortController());
    try {
      const result = await discover(
        repo,
        settings,
        controller.signal,
        (id, s, stats) => {
          if (!controller.signal.aborted)
            mark((prev) => ({
              ...prev,
              [id]: s,
              [id + "Info"]: stats?.label ?? "",
            }));
        },
        ask,
      );
      if (controller.signal.aborted) return;
      if (!result.private)
        recent(
          [result.slug, ...history.filter((h) => h !== result.slug)].slice(
            0,
            8,
          ),
        );
      finish(true);
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
        await new Promise((resolve) => setTimeout(resolve, 780));
      if (controller.signal.aborted) return;
      setReport(result);
      top();
    } catch (e) {
      if (!controller.signal.aborted) warn(message(e));
    } finally {
      if (active.current === controller) {
        run(false);
        active.current = null;
      }
    }
  }
  return (
    <div className={"app" + (dark ? " dark" : "")}>
      <Motion />
      {report && <Terrain dark={dark} ambient green />}
      {!running && (
        <header>
          <nav className="row apart">
            <button
              className="logo"
              aria-label="ADA home"
              onClick={back}
              disabled={running}
            >
              <Brand />
            </button>
            <div className="navlinks row">
              {home && (
                <a className="textButton how" href="#workflow">
                  How it works
                </a>
              )}
              <button
                className="textButton"
                aria-label="History"
                onClick={() => show("history")}
                disabled={running}
              >
                <History />
                <span>History</span>
              </button>
              <span className="divide" />
              <button
                className="icon"
                aria-label={dark ? "Light mode" : "Dark mode"}
                onClick={(e) =>
                  switchTheme(e, () => {
                    theme(!dark);
                    store("ada-theme", dark ? "light" : "dark");
                  })
                }
              >
                {dark ? <Sun /> : <Moon />}
              </button>
              <button
                className="secondary"
                onClick={() => show("settings")}
                disabled={running}
              >
                <SlidersHorizontal />
                <span>Model settings</span>
                {settings.enabled && <i />}
              </button>
            </div>
          </nav>
        </header>
      )}
      {home && (
        <main className="enter">
          <section className="hero">
            <div className="grid" aria-hidden="true" />
            <Terrain dark={dark} />
            <div className="center">
              <div className="eyebrow">
                <i />
                Application Discovery Agent
              </div>
              <h1>
                Understand any
                <br />
                <em>
                  repository<span>.</span>
                </em>
              </h1>
              <p className="lede">
                Turn a GitHub repository into a detailed report on architecture,
                <br className="wide" /> dependencies, security, and more.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  start();
                }}
              >
                <div className="entry row">
                  <Github />
                  <input
                    ref={entry}
                    aria-label="GitHub repository URL"
                    value={repo}
                    placeholder="Paste a GitHub repository URL"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    onChange={(e) => {
                      warn("");
                      change(e.target.value);
                    }}
                  />
                  <button className="primary">
                    Analyze <ArrowRight />
                  </button>
                </div>
                {error && (
                  <p className="error" role="alert">
                    {error}
                  </p>
                )}
                <div className="examples row">
                  <span>Try an example</span>
                  {examples.map((s, i) => (
                    <button type="button" key={s} onClick={() => choose(s)}>
                      <span className={"badge b" + i}>
                        {["N", "ϟ", "ex"][i]}
                      </span>
                      {s.split("/")[1]}
                    </button>
                  ))}
                </div>
                {settings.enabled && (
                  <button
                    type="button"
                    className="textButton connected"
                    onClick={() => show("settings")}
                  >
                    <Settings2 />
                    {settings.cfg.model}
                  </button>
                )}
              </form>
            </div>
            <a
              className="scroll"
              href="#workflow"
              aria-label="Explore how it works"
            >
              <ArrowDown />
            </a>
          </section>
          <Workflow />
        </main>
      )}
      {question && <ReviewPlan question={question} cancel={back} />}
      {running && (
        <Pipeline
          slug={repository(repo)}
          steps={steps}
          back={back}
          ready={ready}
          model={settings.enabled ? settings.cfg.model : ""}
        />
      )}
      {report && <Results r={report} back={back} />}
      {!running && <Footer home={home} />}
      {modal === "history" && (
        <Modal title="Recent repositories" onClose={() => show("")}>
          <p className="muted">
            {history.length
              ? "Select a public repository to analyze it again."
              : "Public repositories you analyze will appear here on this device."}
          </p>
          {history.map((s) => (
            <button className="export row" key={s} onClick={() => choose(s)}>
              <Github />
              {s}
              <ArrowUpRight />
            </button>
          ))}
          {!!history.length && (
            <button className="textButton actions" onClick={() => recent([])}>
              <Trash2 />
              Clear history
            </button>
          )}
        </Modal>
      )}
      {modal === "settings" && (
        <Preferences
          settings={settings}
          close={() => show("")}
          save={(s) => {
            save(s);
            show("");
          }}
        />
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
