import { useState } from "react";
import type { Question } from "./run";
import { Modal } from "./Settings";
export function ReviewPlan({
  question,
  cancel,
}: {
  question: Question;
  cancel: () => void;
}) {
  const { info, answer } = question;
  const [save, set] = useState(false);
  if (info.kind === "retry")
    return (
      <Modal
        title={info.batch ? "Review paused" : "File unavailable"}
        onClose={cancel}
      >
        <p role="alert">{info.message}</p>
        <small>
          Completed work is held in this tab. Retry when access is restored.
          Continuing without this step will mark coverage incomplete.
        </small>
        <div className="row apart actions">
          <button className="textButton" onClick={() => answer({ go: false })}>
            {info.batch
              ? "Finish with source analysis"
              : "Record unreadable file"}
          </button>
          <button className="primary" onClick={() => answer({ go: true })}>
            Retry
          </button>
        </div>
      </Modal>
    );
  return (
    <Modal title="Full repository review" onClose={cancel}>
      <div className="plan-grid">
        {[
          [info.files.toLocaleString(), "Tracked files"],
          [(info.bytes / 1000000).toFixed(2) + " MB", "Input per specialist"],
          ["≈ " + (10 * info.passes + 1).toLocaleString(), "Model requests"],
        ].map(([value, label]) => (
          <div key={label}>
            <strong>{value}</strong>
            <small>{label}</small>
          </div>
        ))}
      </div>
      <p>
        Each of the ten specialists receives every readable text segment at
        commit <b>{info.commit.slice(0, 8)}</b>. One final call combines their
        reviews.
      </p>
      <small>
        Includes generated code, tests and lockfiles. Protected files (
        {info.protected}), binaries and unreadable paths appear separately.
        Redaction is best effort. Only review code you may share with this
        provider.
      </small>
      <small>
        Calls vary by file size. Rate-limited requests retry up to twice after a
        pause. Provider charges and quotas apply. Keep this tab open.
      </small>
      {!info.private && (
        <label className="row">
          <input
            type="checkbox"
            checked={save}
            onChange={(e) => set(e.target.checked)}
          />
          Save public review summaries on this device to resume for 24 hours
        </label>
      )}
      <div className="row apart actions">
        <button className="textButton" onClick={cancel}>
          Cancel
        </button>
        <button className="primary" onClick={() => answer({ go: true, save })}>
          Start full review
        </button>
      </div>
    </Modal>
  );
}
