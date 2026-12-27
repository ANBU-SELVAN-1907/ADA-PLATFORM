import { useState } from "react";
import { ArrowUpRight, ClipboardCheck, Copy, ListChecks } from "lucide-react";
import { handoff } from "../lib/handoff.mjs";
import { source, type Report } from "./engine";
export function Handoff({ r }: { r: Report }) {
  const plan = r.handoff ?? handoff(r);
  const [copied, set] = useState("");
  async function copy() {
    const text = [
      plan.prompt,
      plan.scope,
      ...plan.tickets.map((t) =>
        [
          t.id + " " + t.title,
          t.observation,
          t.task,
          t.accept,
          t.test,
          t.source ? source(r, t.source, t.line) : "",
        ]
          .filter(Boolean)
          .join("\n"),
      ),
    ].join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      set("Copied");
    } catch {
      set("Select the instructions to copy");
    }
  }
  return (
    <details className="handoff">
      <summary>
        <ListChecks />
        Engineering handoff <small>5 checks</small>
      </summary>
      <p>{plan.scope}</p>
      <div className="instructions">
        <button className="textButton" onClick={copy}>
          {copied ? <ClipboardCheck /> : <Copy />}
          {copied || "Copy instructions and checks"}
        </button>
        <p>{plan.prompt}</p>
      </div>
      {plan.tickets.map((t) => (
        <section key={t.id}>
          <h3>
            <span className="mono">{t.id}</span>
            {t.title}
          </h3>
          {t.observation && (
            <p>
              <b>Review</b> {t.observation}
            </p>
          )}
          <p>{t.task}</p>
          <p>
            <b>Acceptance</b> {t.accept}
          </p>
          {t.test && <p>{t.test}</p>}
          {t.source && (
            <a
              href={source(r, t.source, t.line)}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t.source}
              {t.line ? " L" + t.line : ""} <ArrowUpRight />
            </a>
          )}
        </section>
      ))}
      {!!r.signals?.length && (
        <section>
          <h3>Data, errors and telemetry</h3>
          <p>
            First matching location for each signal. Verify each reference in
            context.
          </p>
          {r.signals.map((s) => (
            <div className="row apart signal" key={s.label}>
              <span>{s.label}</span>
              <a
                href={source(r, s.source, s.line)}
                target="_blank"
                rel="noopener noreferrer"
              >
                {s.source} L{s.line}
              </a>
            </div>
          ))}
        </section>
      )}
    </details>
  );
}
