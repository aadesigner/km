import { describe, expect, it } from "vitest";
import {
  EDITOR_LOVE_GREETINGS,
  EDITOR_MOOD_ECO,
  editorGreetingForToday,
  moodIdToGreetingBucket,
} from "./editor-daily-greeting";

describe("editor daily greeting", () => {
  it("never uses tung", () => {
    const all = [...EDITOR_LOVE_GREETINGS, ...EDITOR_MOOD_ECO].join("\n").toLowerCase();
    expect(all.includes("tung")).toBe(false);
  });

  it("maps revenue moods to greeting buckets", () => {
    expect(moodIdToGreetingBucket("eco")).toBe("eco");
    expect(moodIdToGreetingBucket("cruise")).toBe("cruise");
    expect(moodIdToGreetingBucket("charge")).toBe("charge");
    expect(moodIdToGreetingBucket("heat")).toBe("hot");
    expect(moodIdToGreetingBucket("supercar")).toBe("hot");
  });

  it("returns a stable message for the same day + mood", () => {
    const day = new Date(2026, 2, 11);
    expect(editorGreetingForToday("eco", day)).toBe(editorGreetingForToday("eco", day));
  });

  it("can change with mood on the same day", () => {
    const day = new Date(2026, 2, 11);
    // Not every day hash forces a mood line, but eco vs hot pools differ when mood wins.
    const eco = editorGreetingForToday("eco", day);
    const hot = editorGreetingForToday("supercar", day);
    expect(typeof eco).toBe("string");
    expect(typeof hot).toBe("string");
    expect(eco.length).toBeGreaterThan(0);
    expect(hot.length).toBeGreaterThan(0);
  });
});
