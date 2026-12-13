import { describe, expect, it } from "vitest";
import { countAccidentSignals } from "./accident-signals";

describe("countAccidentSignals", () => {
  it("counts one signal for same-day insurance accidents with different amounts", () => {
    expect(
      countAccidentSignals({
        accidents: [
          { date: "2021-09-26", type: "insurance", description: "Own", lossAmount: 1_174_000 },
          { date: "2021-09-26", type: "insurance", description: "Third", lossAmount: 599_869 },
        ],
      }),
    ).toBe(1);
  });

  it("keeps different days separate", () => {
    expect(
      countAccidentSignals({
        accidents: [
          { date: "2021-09-26", type: "insurance", lossAmount: 1000 },
          { date: "2022-01-01", type: "insurance", lossAmount: 2000 },
        ],
      }),
    ).toBe(2);
  });
});
