import { useState, useRef, useEffect } from "react";
import { Check, Download, Pause, Play, Trash2, X } from "lucide-react";
import { desktop, type Snapshot, type Run } from "../studio";
import {
  defaults,
  languages,
  models,
  modes,
  stages,
  voices,
  type Coaches,
  type Language,
  type Profile,
  type Stage,
} from "./profiles";

export function CoachSettings({
  draft,
  coaches,
  close,
  data,
}: {
  draft: Profile;
  coaches: Coaches;
  close: () => void;
  data: Snapshot;
}) {
  const [p, set] = useState(draft);
  const dialog = useRef<HTMLDialogElement>(null);
  const [confirm, ask] = useState("");
  const creating = !coaches.profiles.some((x) => x.id === draft.id);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  function patch(update: Partial<Profile>) {
    set((s) => ({ ...s, ...update }));
  }
  return (
    <dialog className="coach-settings" ref={dialog} onCancel={close}>
      <form
        className="modal"
        onSubmit={(e) => {
          e.preventDefault();
          if (p.name.trim()) {
            coaches.save({ ...p, name: p.name.trim() });
            close();
          }
        }}
      >
        <div className="inline justify-between">
          <h2>{creating ? "New coach" : "Coach settings"}</h2>
          <button
            type="button"
            aria-label="Close"
            className="icon"
            onClick={close}
          >
            <X />
          </button>
        </div>
        <div className="fields">
          <label>
            Language
            <select
              disabled={!creating}
              value={p.language}
              onChange={(e) => set(defaults(e.target.value as Language))}
            >
              {Object.entries(languages).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Coach name
            <input
              required
              maxLength={48}
              value={p.name}
              onChange={(e) => patch({ name: e.target.value })}
            />
          </label>
          <label>
            Level
            <select
              value={p.level}
              onChange={(e) => patch({ level: e.target.value })}
            >
              {[
                "A1 · Beginner",
                "A2 · Elementary",
                "B1 · Intermediate",
                "B2 · Upper intermediate",
                "C1 · Advanced",
                "C2 · Proficient",
              ].map((v) => (
                <option key={v} value={v.slice(0, 2)}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Practice style
            <select
              value={p.mode}
              onChange={(e) =>
                patch({ mode: e.target.value as Profile["mode"] })
              }
            >
              {Object.entries(modes).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Learning goals
          <textarea
            rows={2}
            maxLength={500}
            value={p.goal}
            onChange={(e) => patch({ goal: e.target.value })}
            placeholder="Practice ordering at a café. Use informal language and short questions."
          />
        </label>
        <div>
          <h3>Local pipeline</h3>
          <small>
            {p.tts === "chatterbox"
              ? "Chatterbox also downloads the S3 tokenizer on first use."
              : p.tts === "fish-s2"
                ? "Fish S2 uses more memory and can take longer to answer."
                : p.tts === "mms-ur"
                  ? "MMS uses Urdu script on CPU under CC BY-NC 4.0. Fish S2 uses more memory."
                  : p.mode === "guided"
                    ? "Guided practice allows brief English help. Piper and Kokoro switch voices for English."
                    : "Practice in the target language only."}
          </small>
        </div>
        <div className="fields">
          {(["stt", "llm", "tts"] as const).map((stage) => (
            <label key={stage}>
              {stages[stage]} model
              <select
                value={p[stage]}
                onChange={(e) =>
                  patch({
                    [stage]: e.target.value,
                    ...(stage === "tts"
                      ? { voice: voices(e.target.value, p.language)[0] }
                      : {}),
                  })
                }
              >
                {models
                  .filter(
                    (m) =>
                      m.stage === stage && m.languages.includes(p.language),
                  )
                  .map((m) => (
                    <option value={m.id} key={m.id}>
                      {m.name} · {m.spec.size}
                      {data.health?.models[m.id]?.state === "installed"
                        ? " ✓"
                        : ""}
                    </option>
                  ))}
              </select>
            </label>
          ))}
          <label>
            Speaker
            <select
              value={p.voice}
              onChange={(e) => patch({ voice: e.target.value })}
            >
              {voices(p.tts, p.language).map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            Speech rate · {p.speed.toFixed(2)}×
            <input
              type="range"
              min="0.75"
              max="1.5"
              step=".05"
              value={p.speed}
              onChange={(e) => patch({ speed: Number(e.target.value) })}
            />
          </label>
          <label className="inline">
            <input
              type="checkbox"
              checked={p.auto_stop}
              onChange={(e) => patch({ auto_stop: e.target.checked })}
            />
            Send after a pause
          </label>
        </div>
        <small>
          Each coach keeps 60 turns on this device and uses the last 12 complete
          exchanges. Saved cards stay until removed.
        </small>
        {confirm ? (
          <div className="inline justify-between">
            <span>
              {confirm === "clear"
                ? "Clear this conversation?"
                : "Delete this coach, conversation and deck?"}
            </span>
            <button type="button" className="secondary" onClick={() => ask("")}>
              Cancel
            </button>
            <button
              type="button"
              className="destructive"
              onClick={() => {
                if (confirm === "clear")
                  coaches.update((c) => ({ ...c, history: [] }));
                else coaches.remove();
                close();
              }}
            >
              Confirm
            </button>
          </div>
        ) : (
          <div className="inline">
            {!creating && (
              <>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => ask("clear")}
                >
                  Clear memory
                </button>
                {coaches.profiles.length > 1 && (
                  <button
                    type="button"
                    className="icon danger"
                    aria-label="Delete coach"
                    onClick={() => ask("delete")}
                  >
                    <Trash2 />
                  </button>
                )}
              </>
            )}
            <div className="grow" />
            <button type="submit" className="primary" disabled={!p.name.trim()}>
              {creating ? "Create coach" : "Save changes"}
            </button>
          </div>
        )}
      </form>
    </dialog>
  );
}

export function CoachModels({ data, run }: { data: Snapshot; run: Run }) {
  const [remove, ask] = useState("");
  const [busy, lock] = useState("");
  async function act(id: string, action: string) {
    lock(id);
    ask("");
    try {
      await run("model_action", { id, action });
    } finally {
      lock("");
    }
  }
  return (
    <div className="coach-models">
      {!!data.health?.tutor_models?.length && (
        <button
          className="secondary mb-3"
          disabled={!!busy}
          onClick={async () => {
            lock("release");
            try {
              await run("tutor_control", { action: "release", id: "" });
            } finally {
              lock("");
            }
          }}
        >
          Unload practice models ({data.health.tutor_models.length})
        </button>
      )}
      <small>
        Practice models load on first use. Downloads are shared across coaches
        and the reader.
      </small>
      {Object.entries(stages).map(([stage, title]) => (
        <section key={stage}>
          <h3>{title}</h3>
          <div className="library">
            {models
              .filter((m) => m.stage === (stage as Stage))
              .map((m) => {
                const e = data.health?.models[m.id],
                  state = e?.state;
                const active = data.health?.model_id === m.id;
                const running = state === "downloading";
                const waiting = ["pausing", "cancelling", "updating"].includes(
                  state || "",
                );
                const disabled =
                  !!busy || !desktop || !data.apple || !data.health;
                return (
                  <div className="coach-model entry" key={m.id}>
                    <div>
                      <strong>{m.name}</strong>
                      <small>{m.spec.repo}</small>
                      {e?.error && <small className="problem">{e.error}</small>}
                    </div>
                    <small>
                      {m.languages.map((l) => l.toUpperCase()).join(" · ")}
                    </small>
                    <small>{m.spec.size}</small>
                    <div className="inline justify-end">
                      {remove === m.id ? (
                        <>
                          <button className="secondary" onClick={() => ask("")}>
                            Keep
                          </button>
                          <button
                            className="destructive"
                            onClick={() => act(m.id, "delete")}
                          >
                            Delete
                          </button>
                        </>
                      ) : state === "installed" ? (
                        <>
                          <span className="inline installed">
                            <Check />
                            Installed
                          </span>
                          <button
                            className="icon"
                            disabled={disabled || active}
                            title={
                              active ? "Unload in Reader first" : "Delete model"
                            }
                            aria-label={"Delete " + m.name}
                            onClick={() => ask(m.id)}
                          >
                            <Trash2 />
                          </button>
                        </>
                      ) : waiting ? (
                        <small>{state}…</small>
                      ) : running || state === "error" || state === "paused" ? (
                        <>
                          <span>
                            {running
                              ? Math.round(
                                  (100 * (e?.done || 0)) /
                                    (e?.total || Infinity),
                                ) + "%"
                              : state === "error"
                                ? "Retry"
                                : "Paused"}
                          </span>
                          <button
                            className="icon"
                            aria-label={running ? "Pause" : "Resume"}
                            onClick={() =>
                              act(m.id, running ? "pause" : "download")
                            }
                          >
                            {running ? <Pause /> : <Play />}
                          </button>
                          <button
                            className="icon"
                            aria-label="Cancel download"
                            onClick={() => act(m.id, "cancel")}
                          >
                            <X />
                          </button>
                        </>
                      ) : (
                        <button
                          className="download"
                          disabled={disabled}
                          onClick={() => act(m.id, "download")}
                        >
                          <Download />
                          Download
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
          </div>
        </section>
      ))}
    </div>
  );
}
