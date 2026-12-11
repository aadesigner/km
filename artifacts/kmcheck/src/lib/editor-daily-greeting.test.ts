import { describe, expect, it } from "vitest";
import {
  EDITOR_DAILY_GREETINGS,
  editorGreetingForToday,
  editorGreetingIndexForToday,
} from "./editor-daily-greeting";

describe("editor daily greeting", () => {
  it("has a full rotation of greetings", () => {
    expect(EDITOR_DAILY_GREETINGS.length).toBeGreaterThanOrEqual(20);
  });

  it("returns a stable message for the same day", () => {
    const day = new Date(2026, 2, 11);
    expect(editorGreetingIndexForToday(day)).toBe(editorGreetingIndexForToday(day));
    expect(editorGreetingForToday(day)).toBe(EDITOR_DAILY_GREETINGS[editorGreetingIndexForToday(day)]);
  });

  it("can differ across days", () => {
    const a = editorGreetingIndexForToday(new Date(2026, 2, 11));
    const b = editorGreetingIndexForToday(new Date(2026, 2, 12));
    // Not guaranteed different for every pair, but these two hashes should diverge.
    expect(a).not.toBe(b);
  });
});
