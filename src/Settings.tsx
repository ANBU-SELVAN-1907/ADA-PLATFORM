import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Eye,
  EyeOff,
  X,
  Check,
  LoaderCircle,
  KeyRound,
  RefreshCw,
  LockKeyhole,
} from "lucide-react";
import { providers, endpoint, validModelId } from "../lib/providers.mjs";
import { modelCall, message, type Settings, type Config } from "./engine";
export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="modal-title"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="sheet">
        <div className="row apart">
          <h2 id="modal-title">{title}</h2>
          <button aria-label="Close" className="icon" onClick={onClose}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Preferences({
  settings,
  save,
  close,
}: {
  settings: Settings;
  save: (value: Settings) => void;
  close: () => void;
}) {
  const [cfg, set] = useState(settings.cfg),
    [token, setToken] = useState(settings.token),
    [enabled, toggle] = useState(settings.enabled);
  const [allowPrivate, permit] = useState(settings.allowPrivate ?? false);
  const [visible, show] = useState(false),
    [models, list] = useState<string[]>([]),
    [busy, wait] = useState(""),
    [error, warn] = useState(""),
    [info, note] = useState("");
  const current = useRef<AbortController | null>(null);
  const custom = !providers[cfg.provider].url;
  useEffect(() => () => current.current?.abort(), []);
  function update(p: Partial<Config>) {
    current.current?.abort();
    wait("");
    warn("");
    note("");
    if (!("model" in p)) {
      list([]);
      p.model = "";
    }
    if (p.url !== undefined) {
      p.key = "";
      show(false);
    }
    if (p.url !== undefined || p.key !== undefined) permit(false);
    if (p.key) toggle(true);
    set({ ...cfg, ...p });
  }
  async function request(action: "test" | "models") {
    if (action === "test" && !validModelId(cfg))
      return warn(
        "Enter a model ID. Put credentials only in the API key field.",
      );
    current.current?.abort();
    const controller = (current.current = new AbortController());
    wait(action);
    warn("");
    note("");
    try {
      const result = await modelCall(cfg, action, controller.signal);
      if (controller.signal.aborted) return;
      if (action === "models") {
        const ids = result.models as string[];
        list(ids);
        const model = ids.includes(cfg.model)
          ? cfg.model
          : (cfg.provider === "gemini"
              ? [
                  "gemini-3.1-flash-lite",
                  "gemini-2.5-flash-lite",
                  "gemini-3.5-flash",
                ].find((id) => ids.includes(id))
              : undefined) ||
            ids.find((x) =>
              /^(gpt-4.1-mini$|deepseek-chat$|gemini-2.5-flash$|claude-haiku)/.test(
                x,
              ),
            ) ||
            ids.find(
              (x) =>
                !/(embed|audio|image|whisper|tts|realtime|moderation|dall-e|veo-)/i.test(
                  x,
                ),
            ) ||
            ids[0];
        set({ ...cfg, model });
        note(ids.length + " models returned. Choose a chat model and test it.");
      } else
        note("Connection verified. " + cfg.model + " returned a response.");
    } catch (e) {
      if (!controller.signal.aborted) warn(message(e));
    } finally {
      if (!controller.signal.aborted) wait("");
    }
  }
  function submit() {
    if (enabled) {
      if (!cfg.key || !cfg.model.trim())
        return warn(
          "Enter a key and choose a model, or switch off AI analysis.",
        );
      try {
        if (!validModelId(cfg))
          return warn(
            "Enter a model ID. Put credentials only in the API key field.",
          );
        endpoint(cfg);
      } catch (e) {
        return warn(message(e));
      }
    }
    save({
      cfg: { ...cfg, model: cfg.model.trim() },
      token,
      enabled,
      allowPrivate: !!token && enabled && allowPrivate,
    });
  }
  return (
    <Modal title="Model settings" onClose={close}>
      <p className="muted">
        {custom
          ? "Enter credentials only for an endpoint you trust."
          : "ADA forwards your key to the selected provider through its server."}{" "}
        This tab keeps keys in memory. Reload to clear them.
      </p>
      <label htmlFor="provider">
        Provider
        <select
          id="provider"
          value={cfg.provider}
          onChange={(e) =>
            update({
              provider: e.target.value as Config["provider"],
              key: "",
              url: "",
            })
          }
        >
          {Object.entries(providers).map(([id, p]) => (
            <option key={id} value={id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      {custom && (
        <>
          <label>
            API base URL
            <input
              type="url"
              placeholder={
                cfg.provider === "omniroute"
                  ? "http://localhost:20128/v1"
                  : "https://your-gateway.com/v1"
              }
              value={cfg.url}
              onChange={(e) => update({ url: e.target.value.trim() })}
            />
          </label>
          <small>
            Only use a trusted endpoint. It receives your key and sampled code.
            Local gateways must allow browser access.
          </small>
        </>
      )}
      <label htmlFor="key">API key</label>
      <div className="row">
        <div className="secret">
          <input
            id="key"
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            type={visible ? "text" : "password"}
            value={cfg.key}
            onChange={(e) => update({ key: e.target.value.trim() })}
            placeholder="Paste your API key"
          />
          <button
            className="icon"
            aria-label={visible ? "Hide key" : "Show key"}
            onClick={() => show(!visible)}
          >
            {visible ? <EyeOff /> : <Eye />}
          </button>
        </div>
        <button
          className="secondary"
          disabled={!cfg.key || !!busy}
          onClick={() => request("models")}
        >
          {busy === "models" ? (
            <LoaderCircle className="spin" />
          ) : (
            <RefreshCw />
          )}
          List models
        </button>
      </div>
      <label htmlFor="model">Model ID</label>
      <div className="row">
        <input
          id="model"
          list="models"
          placeholder="Choose or type a model ID"
          value={cfg.model}
          onChange={(e) => update({ model: e.target.value })}
        />
        <datalist id="models">
          {models.map((id) => (
            <option key={id} value={id} />
          ))}
        </datalist>
        <button
          className="secondary"
          disabled={!cfg.key || !cfg.model || !!busy}
          onClick={() => request("test")}
        >
          {busy === "test" ? <LoaderCircle className="spin" /> : <KeyRound />}
          Test key
        </button>
      </div>
      {models.length > 0 && (
        <select
          aria-label="Available models"
          value={models.includes(cfg.model) ? cfg.model : ""}
          onChange={(e) => update({ model: e.target.value })}
        >
          <option value="">Available models ({models.length})</option>
          {models.map((id) => (
            <option key={id}>{id}</option>
          ))}
        </select>
      )}
      {info && (
        <p role="status" className="success">
          {info}
        </p>
      )}
      <label className="row">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => toggle(e.target.checked)}
        />
        Use AI analysis
      </label>
      <small>
        Testing sends one short prompt. AI analysis sends selected source
        excerpts in up to 11 model requests for ten independent reviews and a
        final synthesis. Provider charges may apply.
      </small>
      <details open={!!settings.token}>
        <summary>
          <LockKeyhole size={15} />
          GitHub access {token ? "· token added" : "(optional)"}
        </summary>
        <label>
          Read-only GitHub token
          <input
            autoComplete="off"
            type="password"
            value={token}
            placeholder="For private repositories or higher limits"
            onChange={(e) => {
              setToken(e.target.value.trim());
              permit(false);
            }}
          />
        </label>
        <small>
          Use a fine-grained token with read access to repository contents. Only
          analyze code you may share.
        </small>
        {enabled && token && (
          <label className="row">
            <input
              type="checkbox"
              checked={allowPrivate}
              onChange={(e) => permit(e.target.checked)}
            />
            Allow sending private repository excerpts to this provider
          </label>
        )}
      </details>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="row apart actions">
        <button
          className="textButton"
          onClick={() =>
            save({
              cfg: { ...cfg, key: "", model: "" },
              enabled: false,
              token: "",
            })
          }
        >
          Clear keys
        </button>
        <button className="primary" disabled={!!busy} onClick={submit}>
          <Check />
          Save settings
        </button>
      </div>
    </Modal>
  );
}
