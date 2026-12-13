/** Soft Albanian daily notes for the editor (nuse). Love-only; two slots per day. */

export const EDITOR_GREETING_DISMISS_KEY = "kmcheck-editor-greeting-dismissed";

/** Romantic lines — the only pool shown. */
export const EDITOR_LOVE_GREETINGS = [
  "Përshëndetje nuse :)",
  "Mirëmëngjes, nuse e ëmbël",
  "Erdha të të them: je e mrekullueshme",
  "Pershendetje zemra ime",
  "Nuse, sot je edhe më e bukur",
  "Një puthje e heshtur për ty",
  "Si je sot, dashuria ime?",
  "Hajde ma jep nji perqafim.",
  "Përshëndetje e bukur",
  "Je arsyeja që buzëqesh sot",
  "Një “të dua” i vogël para punës",
  "Je e veçantë. Pik.",
  "Mirëmëngjes, drita ime",
  "Nuse, sot të dua edhe më shumë",
  "Përshëndetje… erdha vetëm për ty",
  "Ti je shtëpia ime, edhe në ekran",
  "Ta haj buzen oj bukuroshe",
  "Pershendetje Nuse :)",
  "Je e fortë, e ëmbël, dhe e imja",
  "Pershendetje dashuri",
  "Prona ime…",
  "Prona ime e ëmbël :)",
  "Përshëndetje, prona ime",
  "Te hengsha cicat sa e mir je,",
] as const;

/** @deprecated keep alias for older tests / imports */
export const EDITOR_DAILY_GREETINGS = EDITOR_LOVE_GREETINGS;

/** 0 = before noon, 1 = noon onward — two greetings per calendar day. */
export function greetingSlotForDate(d = new Date()): 0 | 1 {
  return d.getHours() < 12 ? 0 : 1;
}

function dayKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function slotKey(d = new Date()): string {
  return `${dayKey(d)}-${greetingSlotForDate(d)}`;
}

function slotHash(d = new Date()): number {
  const key = slotKey(d);
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/** Stable index from local calendar day + half-day slot. */
export function editorGreetingIndexForToday(d = new Date(), len = EDITOR_LOVE_GREETINGS.length): number {
  if (len <= 0) return 0;
  return slotHash(d) % len;
}

/**
 * Pick today's love line — stable per half-day slot (changes twice per day).
 * moodId kept for call-site compat; ignored.
 */
export function editorGreetingForToday(_moodId?: unknown, d = new Date()): string {
  const pool = EDITOR_LOVE_GREETINGS;
  const hash = slotHash(d);
  return pool[hash % pool.length]!;
}

export function todayGreetingKey(d = new Date()): string {
  return slotKey(d);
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
