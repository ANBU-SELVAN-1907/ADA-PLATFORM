import { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  Download,
  FileText,
  LoaderCircle,
  Save,
} from "lucide-react";
import { Modal } from "./Settings";
import { message, type Report } from "./engine";
import type { Format } from "./export";
type Ready = { file: File; href: string };
type Picker = (opts: {
  suggestedName: string;
  types: { description: string; accept: Record<string, string[]> }[];
  excludeAcceptAllOption: boolean;
}) => Promise<{ createWritable(): Promise<FileSystemWritableFileStream> }>;
const picker = (window as Window & { showSaveFilePicker?: Picker })
  .showSaveFilePicker;
export function Downloads({ r }: { r: Report }) {
  const [format, choose] = useState<Format>(
    r.samples.length > 2000 ? "JSON" : "PDF",
  );
  const [ready, set] = useState<Ready>();
  const [menu, open] = useState(false),
    [error, warn] = useState(""),
    [saved, note] = useState(""),
    [writing, save] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true,
      url = "";
    set(undefined);
    warn("");
    note("");
    import("./export")
      .then((m) => m.buildReport(r, format))
      .then((file) => {
        if (active) {
          url = URL.createObjectURL(file);
          set({ file, href: url });
        }
      })
      .catch((e) => {
        if (active) warn(message(e));
      });
    return () => {
      active = false;
      if (url) window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    };
  }, [r, format, attempt]);
  async function saveAs() {
    if (!ready || !picker) return;
    warn("");
    save(true);
    try {
      const file = ready.file;
      const handle = await picker.call(window, {
        suggestedName: file.name,
        types: [
          {
            description: "ADA " + format + " report",
            accept: { [file.type]: ["." + format.toLowerCase()] },
          },
        ],
        excludeAcceptAllOption: true,
      });
      const stream = await handle.createWritable();
      try {
        await stream.write(file);
        await stream.close();
      } catch (e) {
        await stream.abort().catch(() => {});
        throw e;
      }
      note("Saved " + file.name);
    } catch (e) {
      if ((e as Error).name !== "AbortError")
        warn("Save As is unavailable. Use the download link instead.");
    } finally {
      save(false);
    }
  }
  function change(fmt: Format) {
    if (format !== fmt) {
      set(undefined);
      warn("");
      note("");
      choose(fmt);
    }
    open(false);
  }
  return (
    <div className="report-files">
      <div className="row file-controls">
        {ready ? (
          <a
            className="primary file-link"
            download={ready.file.name}
            href={ready.href}
            type={ready.file.type}
            onClick={() =>
              note("Download requested. Check your browser’s downloads.")
            }
          >
            <Download />
            Download {format}
          </a>
        ) : error ? (
          <button className="primary" onClick={() => retry((a) => a + 1)}>
            Retry {format}
          </button>
        ) : (
          <button disabled className="primary">
            <LoaderCircle className="spin" />
            Preparing {format}
          </button>
        )}
        <button
          className="secondary"
          disabled={writing}
          aria-label="Export report"
          onClick={() => open(true)}
        >
          Format
          <ChevronDown />
        </button>
      </div>
      <div className="row file-info" role="status">
        {ready && (
          <span title={ready.file.name}>
            {format === "DOCX" ? "Word" : format} ·{" "}
            {Math.ceil(ready.file.size / 1024)} KB
          </span>
        )}
        {ready && picker && (
          <button className="textButton" disabled={writing} onClick={saveAs}>
            <Save />
            Save as…
          </button>
        )}
        {ready && !picker && format === "PDF" && (
          <a href={ready.href} target="_blank" rel="noopener noreferrer">
            Open PDF
          </a>
        )}
      </div>
      {r.samples.length > 2000 && (
        <p className="file-note">
          Large report · JSON opens first to conserve memory. PDF and Word
          remain available under Format.
        </p>
      )}
      {saved && (
        <p className="file-note" role="status">
          {saved}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {menu && (
        <Modal title="Report format" onClose={() => open(false)}>
          <p className="muted">
            Choose one file for the full report, source index and engineering
            handoff. Then download it from the report page.
          </p>
          {(["PDF", "DOCX"] as const).map((fmt) => (
            <button
              className="export row"
              key={fmt}
              onClick={() => change(fmt)}
            >
              <FileText />
              <b>{fmt}</b>
              {fmt === "PDF"
                ? "Formatted report (.pdf)"
                : "Editable Word document (.docx)"}
              {fmt === format && <Check />}
            </button>
          ))}
          <details>
            <summary>Developer options</summary>
            <button className="export row" onClick={() => change("JSON")}>
              <FileText />
              <b>JSON</b>Machine-readable data (.json)
            </button>
          </details>
        </Modal>
      )}
    </div>
  );
}
