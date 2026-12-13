import { describe, expect, it } from "vitest";
import { countAccidentSignals } from "./accident-signals";

describe("countAccidentSignals", () => {
  it("counts provided dated accidents", () => {
    expect(
      countAccidentSignals({
        accidents: [
          { date: "2021-09-26", type: "insurance", lossAmount: 1_174_000 },
          { date: "2022-01-01", type: "insurance", lossAmount: 2_000 },
        ],
      }),
    ).toBe(2);
  });
});
