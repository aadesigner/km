import { describe, expect, it } from "vitest";
import {
  EDITOR_LOVE_GREETINGS,
  editorGreetingForToday,
  greetingSlotForDate,
} from "./editor-daily-greeting";

describe("editor daily greeting", () => {
  it("never uses tung", () => {
    const all = EDITOR_LOVE_GREETINGS.join("\n").toLowerCase();
    expect(all.includes("tung")).toBe(false);
  });

  it("returns a stable message for the same day + slot", () => {
    const morning = new Date(2026, 2, 11, 9, 0, 0);
    expect(editorGreetingForToday(undefined, morning)).toBe(
      editorGreetingForToday(undefined, morning),
    );
  });

  it("uses only love greetings", () => {
    const morning = new Date(2026, 2, 11, 9, 0, 0);
    const evening = new Date(2026, 2, 11, 15, 0, 0);
    expect(EDITOR_LOVE_GREETINGS).toContain(editorGreetingForToday(undefined, morning));
    expect(EDITOR_LOVE_GREETINGS).toContain(editorGreetingForToday(undefined, evening));
  });

  it("can change between morning and afternoon slots", () => {
    const morning = new Date(2026, 2, 11, 9, 0, 0);
    const afternoon = new Date(2026, 2, 11, 14, 0, 0);
    expect(greetingSlotForDate(morning)).toBe(0);
    expect(greetingSlotForDate(afternoon)).toBe(1);
    // Different slots → different hash keys; message may or may not collide by chance,
    // but indices are independently stable.
    expect(editorGreetingForToday(undefined, morning)).toBe(
      editorGreetingForToday(undefined, new Date(2026, 2, 11, 11, 59, 0)),
    );
    expect(editorGreetingForToday(undefined, afternoon)).toBe(
      editorGreetingForToday(undefined, new Date(2026, 2, 11, 23, 0, 0)),
    );
  });

  it("includes the requested copy edits", () => {
    expect(EDITOR_LOVE_GREETINGS).toContain("Je e veçantë. Pik.");
    expect(EDITOR_LOVE_GREETINGS).toContain("Pershendetje Nuse :)");
    expect(EDITOR_LOVE_GREETINGS).toContain("Te hengsha cicat sa e mir je,");
    expect(EDITOR_LOVE_GREETINGS).toContain("Ta haj buzen oj bukuroshe");
    expect(EDITOR_LOVE_GREETINGS).toContain("Hajde ma jep nji perqafim.");
  });
});
