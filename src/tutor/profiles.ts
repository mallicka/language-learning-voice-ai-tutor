import { useEffect, useState } from "react";
import extra from "../../sidecar/tutor_models.json";
import { catalog, type Snapshot } from "../studio";

export const languages = { es: "Spanish", fr: "French", ur: "Urdu" };
export type Language = keyof typeof languages;
export const modes = {
  guided: "Guided",
  immersion: "Immersion",
  pronunciation: "Pronunciation",
};
export const stages = {
  stt: "Transcription",
  llm: "Tutor",
  tts: "Voice",
  vad: "Pause detection",
};
export type Stage = keyof typeof stages;
export interface Card {
  heard: string;
  better: string;
  rule: string;
  category: string;
}
export interface Exchange {
  id: string;
  user: string;
  reply: string;
  card?: Card;
}
export interface Profile {
  id: string;
  language: Language;
  name: string;
  mode: keyof typeof modes;
  level: string;
  goal: string;
  speed: number;
  auto_stop: boolean;
  stt: string;
  llm: string;
  tts: string;
  voice: string;
  history: Exchange[];
  deck: Card[];
}
export const voices = (id: string, lang: Language) => {
  const options =
    catalog.find((m) => m.id === id)?.voices ??
    extra.find((m) => m.id === id)?.voices ??
    [];
  if (id === "piper") return options.filter((v) => v.startsWith(lang + "_"));
  if (id === "kokoro") return options.filter((v) => v.startsWith(lang[0]));
  if (id === "chatterbox") return [lang];
  return options;
};
export const models = [
  ...extra.map((m) => ({ ...m, spec: (m.mlx ?? m.torch)! })),
  ...catalog
    .filter((m) => m.mlx)
    .map((m) => ({
      id: m.id,
      stage: "tts",
      name: m.name,
      spec: m.mlx!,
      languages: Object.keys(languages).filter((k) =>
        m.languages.includes(languages[k as Language]),
      ),
    })),
];
export const model = (id: string) => models.find((m) => m.id === id)!;
export function chosen(p: Profile) {
  return [p.stt, p.llm, p.tts, "silero"].map(model);
}
export function missing(p: Profile, data: Snapshot) {
  return chosen(p).filter(
    (m) => data.health?.models[m.id]?.state !== "installed",
  );
}
export function defaults(language: Language): Profile {
  const ur = language === "ur";
  return {
    id: crypto.randomUUID(),
    name: languages[language] + " coach",
    language,
    mode: "guided",
    level: "A2",
    goal: "",
    auto_stop: true,
    speed: 0.95,
    stt: ur ? "whisper-small" : "cohere-nano",
    llm: "qwen4",
    tts: ur ? "piper" : "kokoro",
    voice: ur ? "ur_PK-fasih" : language === "es" ? "ef_dora" : "ff_siwis",
    history: [],
    deck: [],
  };
}

const key = "lingua.coaches.v1";
interface Library {
  profiles: Profile[];
  selected: string;
}
function read(): Library {
  const raw = localStorage.getItem(key);
  if (raw) return JSON.parse(raw);
  const profiles = (Object.keys(languages) as Language[]).map(defaults);
  return { profiles, selected: profiles[0].id };
}
export function useCoaches() {
  const [library, set] = useState<Library>(read);
  const [storageError, report] = useState(false);
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(library));
      report(false);
    } catch {
      report(true);
    }
  }, [library]);
  const current = library.profiles.find((p) => p.id === library.selected)!;
  function save(p: Profile) {
    set((s) => ({
      selected: p.id,
      profiles: s.profiles.some((x) => x.id === p.id)
        ? s.profiles.map((x) => (x.id === p.id ? p : x))
        : [...s.profiles, p],
    }));
  }
  function update(edit: (p: Profile) => Profile) {
    set((s) => ({
      ...s,
      profiles: s.profiles.map((x) => (x.id === current.id ? edit(x) : x)),
    }));
  }
  function remove() {
    set((s) => {
      const profiles = s.profiles.filter((x) => x.id !== current.id);
      return profiles.length ? { profiles, selected: profiles[0].id } : s;
    });
  }
  return {
    profiles: library.profiles,
    current,
    select: (selected: string) => set((s) => ({ ...s, selected })),
    save,
    update,
    remove,
    storageError,
  };
}
export type Coaches = ReturnType<typeof useCoaches>;
