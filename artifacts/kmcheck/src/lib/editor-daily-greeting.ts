import type { AdminRevenueMoodId } from "@/lib/admin-revenue-mood";

/** Soft Albanian daily notes for the editor (nuse). Mood + day pick. */

export const EDITOR_GREETING_DISMISS_KEY = "kmcheck-editor-greeting-dismissed";

/** Romantic base lines (always available as mix-ins). */
export const EDITOR_LOVE_GREETINGS = [
  "Përshëndetje nuse :)",
  "Mirëmëngjes, nuse e ëmbël",
  "Erdha të të them: je e mrekullueshme",
  "Pershendetje zemra ime",
  "Nuse, sot je edhe më e bukur",
  "Një puthje e heshtur për ty",
  "Si je sot, dashuria ime?",
  "Mirë se erdhe, nuse ime",
  "Përshëndetje e bukur",
  "Je arsyeja që buzëqesh sot",
  "Një “të dua” i vogël para punës",
  "Je e veçantë. Pika.",
  "Mirëmëngjes, drita ime",
  "Nuse, sot të dua edhe më shumë",
  "Përshëndetje… erdha vetëm për ty",
  "Ti je shtëpia ime, edhe në ekran",
  "Nuse ime e bukur — fillojmë?",
  "Nuse :) unë të mendoj",
  "Je e fortë, e ëmbël, dhe e imja",
  "Pershendetje dashuri",
  "Prona ime…",
  "Prona ime e ëmbël :)",
  "Përshëndetje, prona ime",
  "Prona ime — sot je e gjitha ime",
] as const;

/** Slow day — soft / a bit down. */
export const EDITOR_MOOD_ECO = [
  "Përshëndetje nuse… pak dobët sot :(",
  "Si po shkon kmcheck sot? Ngadalë…",
  "Nuse, sot jemi pak të qetë me shitjet",
  "Pershendetje nuse… dita po niset ngadalë",
  "Prona ime… sot kmcheck është pak i heshtur",
  "Si po shkon kmcheck sot? Ende po ngrohet",
] as const;

/** Steady / okay. */
export const EDITOR_MOOD_CRUISE = [
  "Si po shkon kmcheck sot? Po ecën normalisht :)",
  "Përshëndetje nuse — sot jemi në ritëm të qetë",
  "Nuse, kmcheck po shkon okej sot",
  "Pershendetje nuse… s’është keq, po ecën",
  "Prona ime — dita po mban një ritëm të mirë",
] as const;

/** Building well. */
export const EDITOR_MOOD_CHARGE = [
  "Si po shkon kmcheck sot? Po shkon mirë!",
  "Përshëndetje nuse — sot po ngrihet bukur",
  "Nuse, kmcheck po ecën fort sot :)",
  "Pershendetje nuse… sot duket ditë e mirë",
  "Prona ime — shitjet po lëvizin bukur",
] as const;

/** Hot / celebrating. */
export const EDITOR_MOOD_HOT = [
  "Si po shkon kmcheck sot? Po fluturon!",
  "Përshëndetje nuse — sot jemi zjarr!",
  "Nuse, kmcheck sot po bën ditë të madhe",
  "Pershendetje nuse… sot jemi shumë mirë!",
  "Prona ime — sot kmcheck po shkëlqen",
  "Nuse e ëmbël, sot po fitojmë bukur!",
] as const;

/** @deprecated keep alias for older tests / imports */
export const EDITOR_DAILY_GREETINGS = EDITOR_LOVE_GREETINGS;

export type EditorGreetingMoodBucket = "eco" | "cruise" | "charge" | "hot";

export function moodIdToGreetingBucket(moodId: AdminRevenueMoodId | null | undefined): EditorGreetingMoodBucket {
  switch (moodId) {
    case "eco":
      return "eco";
    case "cruise":
      return "cruise";
    case "charge":
      return "charge";
    case "heat":
    case "blaze":
    case "supercar":
      return "hot";
    default:
      return "cruise";
  }
}

function poolForBucket(bucket: EditorGreetingMoodBucket): readonly string[] {
  switch (bucket) {
    case "eco":
      return EDITOR_MOOD_ECO;
    case "cruise":
      return EDITOR_MOOD_CRUISE;
    case "charge":
      return EDITOR_MOOD_CHARGE;
    case "hot":
      return EDITOR_MOOD_HOT;
  }
}

function dayKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function dayHash(d = new Date()): number {
  const key = dayKey(d);
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/** Stable index from local calendar day. */
export function editorGreetingIndexForToday(d = new Date(), len = EDITOR_LOVE_GREETINGS.length): number {
  if (len <= 0) return 0;
  return dayHash(d) % len;
}

/**
 * Pick today's line: ~2/3 mood/kmcheck, ~1/3 love — stable for the day + mood bucket.
 */
export function editorGreetingForToday(
  moodId?: AdminRevenueMoodId | null,
  d = new Date(),
): string {
  const bucket = moodIdToGreetingBucket(moodId);
  const moodPool = poolForBucket(bucket);
  const hash = dayHash(d);
  // Prefer business/mood lines most days; still sprinkle love notes.
  const useMood = hash % 3 !== 0;
  const pool = useMood ? moodPool : EDITOR_LOVE_GREETINGS;
  return pool[hash % pool.length]!;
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
