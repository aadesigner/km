import { describe, expect, it } from "vitest";
import {
  WDDHF0CB8EA891631_CORRECT_CLAIMS,
  repairWddhf0cb8ea891631KrInsurance,
} from "./wddhf0cb8ea891631KrInsuranceRepair.js";

describe("repairWddhf0cb8ea891631KrInsurance", () => {
  it("replaces tiny labor+paint lossAmounts with real estimates", () => {
    const before = {
      insuranceClaims: [
        {
          date: "2022-06-28",
          type: "Insurance claim",
          lossAmount: 758,
          laborCost: 444,
          paintingCost: 314,
        },
        {
          date: "2021-09-26",
          type: "Insurance claim",
          lossAmount: 1772,
          partCost: 407,
          laborCost: 348,
          paintingCost: 1017,
        },
      ],
      accidents: [
        {
          date: "2022-06-28",
          type: "insurance",
          country: "KR",
          currency: "KRW",
          lossAmount: 758,
          severity: "minor",
        },
        {
          date: "2020-01-01",
          type: "collision",
          country: "DE",
          description: "Keep me",
        },
      ],
      vehicleExtras: [],
    };

    const out = repairWddhf0cb8ea891631KrInsurance(before);
    expect(out.changed).toBe(true);
    expect(out.claimsAfter).toBe(WDDHF0CB8EA891631_CORRECT_CLAIMS.length);

    const claims = out.data.insuranceClaims as Array<Record<string, unknown>>;
    expect(claims.find((c) => c.date === "2022-06-28")?.lossAmount).toBe(759_249);
    expect(claims.filter((c) => c.date === "2021-09-26")).toHaveLength(2);
    expect(claims.some((c) => c.date === "2021-09-26" && c.lossAmount === 1_174_000)).toBe(true);
    expect(claims.some((c) => c.date === "2021-09-26" && c.lossAmount === 599_869)).toBe(true);
    expect(claims.find((c) => c.date === "2015-02-08")?.lossAmount).toBe(1_954_000);

    const accidents = out.data.accidents as Array<Record<string, unknown>>;
    expect(accidents.some((a) => a.description === "Keep me")).toBe(true);
    expect(accidents.some((a) => a.date === "2022-06-28" && a.lossAmount === 759_249)).toBe(true);
    expect(out.data.accidentCount).toBe(accidents.length);

    const extras = out.data.vehicleExtras as Array<Record<string, unknown>>;
    expect(extras.some((e) => String(e.key) === "kr_parts_sheet_metal")).toBe(true);
  });

  it("is idempotent when already corrected", () => {
    const first = repairWddhf0cb8ea891631KrInsurance({
      insuranceClaims: [],
      accidents: [],
      vehicleExtras: [],
    });
    const second = repairWddhf0cb8ea891631KrInsurance(first.data);
    expect(second.changed).toBe(false);
  });
});
