import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  AudioLines,
  Bookmark,
  BookOpen,
  Check,
  CircleCheck,
  Download,
  Mic,
  SlidersHorizontal,
  Square,
  Volume2,
  X,
} from "lucide-react";
import { command, desktop, type Snapshot, type Run } from "../studio";
import { Wave } from "../components/Wave";
import {
  chosen,
  languages,
  missing,
  modes,
  type Card,
  type Coaches,
} from "./profiles";
import { useTurn } from "./useTurn";

const greetings = {
  es: [
    "¡Hola! ¿Cómo estás?",
    "Me llamo…",
    "tener",
    "tengo",
    "Use tengo when talking about yourself.",
  ],
  fr: [
    "Bonjour ! Ça va ?",
    "Je m’appelle…",
    "à la cinéma",
    "au cinéma",
    "Cinéma is masculine, so à + le becomes au.",
  ],
  ur: [
    "السلام علیکم، آپ کیسے ہیں؟",
    "میرا نام…",
    "آپ کیسے ہو",
    "آپ کیسے ہیں",
    "Use ہیں with the respectful آپ.",
  ],
};
const same = (a: Card, b: Card) => a.heard === b.heard && a.better === b.better;

export function Practice({
  coaches,
  data,
  run,
  openModels,
  edit,
  editing,
}: {
  editing: boolean;
  coaches: Coaches;
  data: Snapshot;
  run: Run;
  openModels: () => void;
  edit: () => void;
}) {
  const { current: p, update } = coaches;
  const [draft, write] = useState("");
  const [deck, showDeck] = useState(false);
  const [highlight, focus] = useState("");
  const [downloading, lock] = useState(false);
  const [saved, exported] = useState("");
  const { start, stop, finish, status, level, error, report } =
    useTurn(coaches);
  useEffect(() => {
    if (editing) void stop();
  }, [editing]);
  const history = useRef<HTMLDivElement>(null);
  const absent = missing(p, data);
  const ready = !absent.length;
  const textReady = !absent.some((m) => m.id === p.llm || m.id === p.tts);
  const audioReady = data.health?.models[p.tts]?.state === "installed";
  const transferring = absent.filter((m) =>
    ["downloading", "pausing", "cancelling", "updating"].includes(
      data.health?.models[m.id]?.state || "",
    ),
  );
  const available = absent.filter((m) => !transferring.includes(m));
  const [greeting, starter, heard, better, rule] = greetings[p.language];
  const notes = p.history
    .filter((x) => x.card)
    .map((x) => ({ id: x.id, card: x.card! }))
    .reverse();
  const cards = deck
    ? p.deck.map((card, i) => ({ id: String(i), card }))
    : notes;
  const listening = status === "Listening";
  const busy = !!status;
  const empty = !p.history.length;
  const size = available.reduce(
    (n, m) =>
      n + parseFloat(m.spec.size) * (m.spec.size.includes("GB") ? 1000 : 1),
    0,
  );
  useEffect(() => {
    const el = history.current;
    if (el)
      el.scrollTo({
        top: el.scrollHeight,
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
  }, [p.history, ready]);
  async function download() {
    lock(true);
    try {
      for (const m of available)
        if (!(await run("model_action", { id: m.id, action: "download" })))
          break;
    } finally {
      lock(false);
    }
  }
  function toggle(card: Card) {
    exported("");
    update((c) => ({
      ...c,
      deck: c.deck.some((n) => same(n, card))
        ? c.deck.filter((n) => !same(n, card))
        : [card, ...c.deck],
    }));
  }
  function jump(id: string) {
    showDeck(false);
    focus(id);
    requestAnimationFrame(() =>
      document
        .getElementById("note-" + id)
        ?.scrollIntoView({ block: "nearest" }),
    );
  }
  function setup() {
    return (
      <div className="practice-setup">
        {desktop && !data.apple ? (
          <small>Voice practice requires Apple Silicon.</small>
        ) : (
          <>
            {available.length > 0 && (
              <button
                className="primary"
                disabled={!desktop || !data.health || downloading}
                onClick={download}
              >
                <Download />
                Download {available.length === 1 ? "model" : "models"} · ~
                {size >= 1000 ? (size / 1000).toFixed(1) + " GB" : size + " MB"}
              </button>
            )}
            <button className="setup-detail" onClick={openModels}>
              {transferring.length
                ? `Downloading ${transferring.length} · View progress`
                : !desktop
                  ? "Open the desktop app to download and practice"
                  : "Manage downloads"}
            </button>
            {absent.some(
              (m) => data.health?.models[m.id]?.state === "error",
            ) && (
              <small className="problem">
                Download failed. Check Model Hub for details.
              </small>
            )}
          </>
        )}
      </div>
    );
  }
  const orb = (
    <div
      className={"voice-orb " + (busy ? "active" : "")}
      style={{ transform: `scale(${1 + level * 0.24})` }}
      aria-hidden="true"
    >
      <AudioLines />
    </div>
  );
  return (
    <>
      <div className="practice-heading">
        <div>
          <h1>{p.name}</h1>
          <small>
            {languages[p.language]} · {p.level} · {modes[p.mode]} · {p.speed}×
          </small>
        </div>
        <button className="secondary" onClick={edit}>
          <SlidersHorizontal />
          Coach settings
        </button>
      </div>
      <div className="practice-grid">
        <section className="conversation">
          <div className="conversation-scroll" ref={history}>
            {empty ? (
              <div className="welcome">
                <div className="wave-orb">
                  <Wave />
                  {orb}
                </div>
                <h2 lang={p.language} dir="auto">
                  {greeting}
                </h2>
                <p>
                  {ready
                    ? p.mode === "pronunciation"
                      ? "Ask for a phrase to shadow, then repeat it aloud."
                      : `Introduce yourself or start with “${starter}”`
                    : "Download your coach’s models to practice on this Mac."}
                </p>
                {!ready && setup()}
                {p.tts === "mms-ur" && (
                  <small>Urdu script · MMS on CPU · CC BY-NC 4.0</small>
                )}
              </div>
            ) : (
              p.history.map((x) => {
                const at = x.card ? x.user.indexOf(x.card.heard) : -1;
                return (
                  <div key={x.id} className="exchange">
                    <div className="learner" dir="auto">
                      {x.card && at >= 0 ? (
                        <>
                          {x.user.slice(0, at)}
                          <button onClick={() => jump(x.id)}>
                            {x.card.heard}
                          </button>
                          {x.user.slice(at + x.card.heard.length)}
                        </>
                      ) : (
                        x.user
                      )}
                    </div>
                    {x.reply && (
                      <div className="reply">
                        <AudioLines />
                        <p lang={p.language} dir="auto">
                          {x.reply}
                        </p>
                        <button
                          className="icon"
                          disabled={!audioReady}
                          onClick={() => start("replay", x.reply)}
                          aria-label="Replay tutor"
                        >
                          <Volume2 />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
          {!empty && !ready && setup()}
          <div className="composer">
            {error && (
              <div className="inline problem">
                {error}
                <button
                  className="icon"
                  aria-label="Dismiss"
                  onClick={() => report("")}
                >
                  <X />
                </button>
              </div>
            )}
            {busy && (
              <div className="inline turn-status" role="status">
                {orb}
                {status}…
                <button className="secondary" onClick={stop}>
                  <Square />
                  Stop
                </button>
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (textReady && draft.trim()) {
                  void start("text", draft.trim());
                  write("");
                }
              }}
            >
              <input
                aria-label="Message your tutor"
                dir="auto"
                maxLength={1500}
                value={draft}
                onChange={(e) => write(e.target.value)}
                placeholder="Type a message…"
              />
              {!!draft.trim() && (
                <button
                  type="submit"
                  className="icon"
                  disabled={!textReady}
                  aria-label="Send message"
                >
                  <ArrowUp />
                </button>
              )}
              <button
                type="button"
                className="primary"
                disabled={!ready}
                onClick={() => (listening ? finish() : start("mic"))}
              >
                {listening ? <Check /> : <Mic />}
                {listening ? "Send" : busy ? "Interrupt" : "Speak"}
              </button>
            </form>
            <button
              className="pipeline-summary"
              onClick={edit}
              title="Change models"
            >
              {chosen(p)
                .slice(0, 3)
                .map((m) => (
                  <span key={m.id}>{m.name.split(" · ")[0]}</span>
                ))}
            </button>
          </div>
        </section>
        <section className="notes">
          <div className="tabs">
            <button aria-pressed={!deck} onClick={() => showDeck(false)}>
              <BookOpen />
              Coach
            </button>
            <button aria-pressed={deck} onClick={() => showDeck(true)}>
              <Bookmark />
              Deck <b>{p.deck.length}</b>
            </button>
          </div>
          <div className="card-stack">
            {!cards.length &&
              (deck ? (
                <p>Save a correction to review it here.</p>
              ) : (
                <>
                  <p>
                    Corrections appear here while you talk. Tap an underlined
                    phrase to find its note.
                  </p>
                  <article className="coach-note example">
                    <small>Example</small>
                    <del dir="auto">{heard}</del>
                    <strong dir="auto">{better}</strong>
                    <p>{rule}</p>
                  </article>
                </>
              ))}
            {cards.map(({ id, card }) => {
              const kept = p.deck.some((c) => same(c, card));
              return (
                <article
                  id={"note-" + id}
                  key={id}
                  className={
                    "coach-note " +
                    (!deck && highlight === id ? "selected" : "")
                  }
                >
                  <small>{card.category}</small>
                  <del dir="auto">{card.heard}</del>
                  <div className="inline">
                    <strong dir="auto">{card.better}</strong>
                    <button
                      aria-label="Hear correction at 0.85×"
                      title="Hear at 0.85×"
                      className="icon"
                      disabled={!audioReady}
                      onClick={() => start("replay", card.better, 0.85)}
                    >
                      <Volume2 />
                    </button>
                  </div>
                  <p>{card.rule}</p>
                  <button
                    className="inline save-card"
                    aria-pressed={kept}
                    onClick={() => toggle(card)}
                  >
                    {kept ? <CircleCheck /> : <Bookmark />}
                    {kept
                      ? deck
                        ? "Remove from deck"
                        : "Saved"
                      : "Save to deck"}
                  </button>
                </article>
              );
            })}
          </div>
          {deck && p.deck.length > 0 && (
            <div className="export-deck">
              <button
                className="secondary"
                onClick={() =>
                  command<string>("export_deck", { cards: p.deck })
                    .then(exported)
                    .catch((e) => report(String(e)))
                }
              >
                <Download />
                Export JSON
              </button>
              {saved && (
                <small>Saved to Downloads · {saved.split("/").pop()}</small>
              )}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
