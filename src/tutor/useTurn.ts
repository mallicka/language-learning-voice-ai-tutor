import { Channel } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { command, desktop, subscribe } from "../studio";
import type { Card, Coaches, Exchange } from "./profiles";

type Event =
  | {
      type: "transcript" | "tts_sentence" | "warning" | "status" | "error";
      text: string;
    }
  | { type: "coach_card"; data: Card }
  | { type: "level"; value: number }
  | { type: "audio"; pcm: string; rate: number }
  | { type: "done" };
type Job = { id: string; audio: AudioContext; end: number; timers: number[] };
function control(id: string, action: string) {
  return command("tutor_control", { id, action });
}

export function useTurn({ current: p, update }: Coaches) {
  const [status, setStatus] = useState("");
  const [level, meter] = useState(0);
  const [error, report] = useState("");
  const live = useRef<Job | null>(null);
  const sequence = useRef(0);
  async function stop() {
    sequence.current++;
    const job = live.current;
    live.current = null;
    setStatus("");
    meter(0);
    if (job) {
      job.timers.forEach(clearTimeout);
      void job.audio.close();
      await control(job.id, "cancel").catch((e) => report(String(e)));
    }
  }
  useEffect(() => {
    const off = subscribe("studio-hidden", () => void stop());
    return () => {
      off();
      void stop();
    };
  }, []);
  const finish = () => {
    if (live.current)
      void control(live.current.id, "finish").catch((e) => report(String(e)));
  };
  async function start(
    kind: "text" | "mic" | "replay",
    text = "",
    speed = p.speed,
  ) {
    if (!desktop) return;
    const audio = new AudioContext();
    void audio.resume();
    if (live.current) {
      const expected = sequence.current + 1;
      await stop();
      if (sequence.current !== expected || live.current) {
        void audio.close();
        return;
      }
    }
    report("");
    const id = crypto.randomUUID();
    const job: Job = { id, audio, timers: [], end: 0 };
    live.current = job;
    setStatus(kind === "replay" ? "Preparing audio" : "Starting");
    const events = new Channel<Event>();
    const patch = (edit: (x: Exchange) => Exchange) =>
      update((c) => ({
        ...c,
        history: c.history.map((x) => (x.id === id ? edit(x) : x)),
      }));
    function schedule(fn: () => void) {
      if (job.end <= audio.currentTime) return fn();
      job.timers.push(
        window.setTimeout(
          () => {
            if (live.current === job) fn();
          },
          Math.max(0, (job.end - audio.currentTime) * 1000),
        ),
      );
    }
    function complete() {
      if (live.current !== job) return;
      live.current = null;
      setStatus("");
      meter(0);
      void audio.close();
    }
    events.onmessage = (e) => {
      if (live.current !== job) return;
      switch (e.type) {
        case "status":
          setStatus(e.text);
          break;
        case "level":
          meter(e.value);
          break;
        case "transcript":
          setStatus("Thinking");
          meter(0);
          update((c) => ({
            ...c,
            history: [...c.history.slice(-59), { id, user: e.text, reply: "" }],
          }));
          break;
        case "coach_card":
          patch((x) => ({ ...x, card: e.data }));
          break;
        case "tts_sentence":
          if (kind !== "replay")
            schedule(() =>
              patch((x) => ({
                ...x,
                reply: [x.reply, e.text].filter(Boolean).join(" "),
              })),
            );
          break;
        case "audio": {
          const raw = atob(e.pcm);
          const samples = new Int16Array(
            Uint8Array.from(raw, (ch) => ch.charCodeAt(0)).buffer,
          );
          const buf = audio.createBuffer(1, samples.length, e.rate);
          const out = buf.getChannelData(0);
          for (let i = 0; i < samples.length; i++) out[i] = samples[i] / 32768;
          const node = audio.createBufferSource();
          node.buffer = buf;
          node.connect(audio.destination);
          const at = Math.max(audio.currentTime, job.end);
          node.start(at);
          job.end = at + buf.duration;
          setStatus("Speaking");
          break;
        }
        case "error":
        case "warning":
          report(e.text);
          break;
        case "done":
          schedule(complete);
          break;
      }
    };
    const { language, level, mode, goal, voice, stt, llm, tts, auto_stop } = p;
    const history = p.history
      .filter((x) => x.reply)
      .slice(-12)
      .map((x) => ({ user: x.user, reply: x.reply.slice(0, 1800) }));
    try {
      await command("tutor_turn", {
        request: {
          id,
          kind,
          text,
          language,
          level,
          mode,
          goal,
          voice,
          stt,
          llm,
          tts,
          speed,
          auto_stop,
          history,
        },
        events,
      });
    } catch (e) {
      if (live.current === job) {
        report(String(e));
        complete();
      }
    }
  }
  return { start, stop, finish, status, level, error, report };
}
