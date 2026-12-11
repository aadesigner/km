/** Soft Albanian daily notes for the editor (nuse). Stable pick per calendar day. */

export const EDITOR_GREETING_DISMISS_KEY = "kmcheck-editor-greeting-dismissed";

export const EDITOR_DAILY_GREETINGS = [
  "Përshëndetje nuse :)",
  "Mirëmëngjes, nuse e ëmbël",
  "Tung nuse — e di që e bën ditën më të bukur",
  "Erdha të të them: je e mrekullueshme",
  "Pershendetje zemra ime",
  "Nuse, sot je edhe më e bukur",
  "Një puthje e heshtur për ty",
  "Si je sot, dashuria ime?",
  "Tung princeshë — gati për botën?",
  "Të mungove… edhe pse je këtu",
  "Mirë se erdhe, nuse ime",
  "Dita pa ty nuk ka kuptim — mirë që je",
  "Përshëndetje e bukur",
  "Je arsyeja që buzëqesh sot",
  "Tung nuse, ti je forca ime e qetë",
  "Një “të dua” i vogël para punës",
  "Pershendetje nuse — mos u lodh shumë sot",
  "Je e veçantë. Pika.",
  "Mirëmëngjes, drita ime",
  "Nuse, sot të dua edhe më shumë",
  "Tung e ëmbël — unë jam krenar për ty",
  "Si po shkon dita jote, zemër?",
  "Përshëndetje… erdha vetëm për ty",
  "Ti je shtëpia ime, edhe në ekran",
  "Nuse ime e bukur — fillojmë?",
  "Një ditë e qetë dhe e ëmbël për ty",
  "Tung nuse :) unë të mendoj",
  "Je e fortë, e ëmbël, dhe e imja",
  "Pershendetje dashuri",
  "Mbrëmë të ëndërrava. Sot të përshëndes",
] as const;

function dayKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Stable index from local calendar day (same message all day). */
export function editorGreetingIndexForToday(d = new Date()): number {
  const key = dayKey(d);
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return hash % EDITOR_DAILY_GREETINGS.length;
}

export function editorGreetingForToday(d = new Date()): string {
  return EDITOR_DAILY_GREETINGS[editorGreetingIndexForToday(d)]!;
}

export function todayGreetingKey(d = new Date()): string {
  return dayKey(d);
}

export function wasEditorGreetingDismissedToday(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(EDITOR_GREETING_DISMISS_KEY) === todayGreetingKey();
  } catch {
    return false;
  }
}

export function dismissEditorGreetingForToday(): void {
  try {
    window.localStorage.setItem(EDITOR_GREETING_DISMISS_KEY, todayGreetingKey());
  } catch {
    /* ignore */
  }
}
