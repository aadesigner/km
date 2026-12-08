import { describe, expect, it } from "vitest";
import { stripInsuranceCostBreakdownFromDescription } from "./insurance-claims";

describe("stripInsuranceCostBreakdownFromDescription", () => {
  it("removes verbose component operations lists (No. N ... (Detachable/Removable/...))", () => {
    const input =
      "No. 1 Muffler (Detachable); No. 2 Muffler (Middle) (Detachable); Various instrument cables (detachable); " +
      "Constant velocity joint (right) (replace); Radiator fan (removable); Radiator grille (replacement)";
    const out = stripInsuranceCostBreakdownFromDescription(input, { stripComponentList: true });
    expect(out).toBeNull();
  });

  it("still removes the parts/labor/paint money breakdown when requested", () => {
    const input = "parts ₩693,520, labor ₩169,280, paint ₩211,870";
    const out = stripInsuranceCostBreakdownFromDescription(input, { stripBreakdown: true });
    expect(out).toBeNull();
  });

  it("does not remove normal narrative descriptions when only stripComponentList is enabled", () => {
    const input = "Own damage 1,280,000 KRW · Third party 0 KRW";
    const out = stripInsuranceCostBreakdownFromDescription(input, { stripComponentList: true });
    expect(out).toBeTruthy();
  });
});

