import { describe, expect, it } from "vitest";
import {
  isKoreanMarketInsuranceClaim,
  sanitizeInsuranceClaims,
  sanitizeAccidents,
} from "./report-display";

describe("sanitizeInsuranceClaims for US-origin cars", () => {
  it("detects Encar KRW claim stubs", () => {
    expect(
      isKoreanMarketInsuranceClaim({
        date: "2026-02-03",
        type: "Insurance claim",
        lossAmount: 1_280_000,
        currency: "KRW",
        description: "Own damage 1,280,000 KRW · Third party 0 KRW",
      }),
    ).toBe(true);
  });

  it("drops Korean KRW claims when vehicle country is USA", () => {
    const out = sanitizeInsuranceClaims(
      [
        {
          date: "2026-02-03",
          type: "Insurance claim",
          lossAmount: 1_280_000,
          currency: "KRW",
          description: "Own damage 1,280,000 KRW · Third party 0 KRW",
        },
        {
          date: "2025-01-01",
          type: "Collision",
          lossAmount: 2500,
          currency: "USD",
          description: "US claim",
        },
      ],
      2018,
      "United States",
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.currency).toBe("USD");
  });

  it("keeps KRW claims for Korean vehicles", () => {
    const out = sanitizeInsuranceClaims(
      [
        {
          date: "2026-02-03",
          type: "Insurance claim",
          lossAmount: 1_280_000,
          currency: "KRW",
          description: "Own damage 1,280,000 KRW · Third party 0 KRW",
        },
      ],
      2021,
      "South Korea",
    );
    expect(out).toHaveLength(1);
  });

  it("keeps the claim but drops $0/$1 parts/labor/paint crumbs", () => {
    const out = sanitizeInsuranceClaims(
      [
        {
          date: "2019-07-23",
          type: "insurance_third_party_own_damage",
          lossAmount: 761_750,
          partCost: null,
          laborCost: 181,
          paintingCost: 580,
          description: "Estimated repair cost 761,750 KRW",
        },
        {
          date: "2021-09-26",
          type: "insurance_third_party_own_damage",
          lossAmount: 1_174_000,
          partCost: null,
          laborCost: 288,
          paintingCost: 886,
          description: "Estimated repair cost 1,174,000 KRW",
        },
      ],
      2014,
      "South Korea",
    );
    expect(out).toHaveLength(2);
    expect(out[0]?.lossAmount).toBe(761_750);
    expect(out[0]?.laborCost).toBeNull();
    expect(out[0]?.paintingCost).toBeNull();
    expect(out[1]?.lossAmount).toBe(1_174_000);
    expect(out[1]?.laborCost).toBeNull();
    expect(out[1]?.paintingCost).toBeNull();
  });

  it("keeps grid costs but removes duplicate parts/labor/paint text from description", () => {
    const out = sanitizeInsuranceClaims(
      [
        {
          date: "2020-05-01",
          type: "insurance_own_damage",
          lossAmount: 1_074_670,
          partCost: 693_520,
          laborCost: 169_280,
          paintingCost: 211_870,
          description: "parts ₩693,520, labor ₩169,280, paint ₩211,870",
        },
      ],
      2015,
      "South Korea",
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.partCost).toBe(693_520);
    expect(out[0]?.laborCost).toBe(169_280);
    expect(out[0]?.paintingCost).toBe(211_870);
    expect(out[0]?.description).toBeNull();
  });

  it("scrubs cached dump titles and descriptions", () => {
    const out = sanitizeInsuranceClaims(
      [
        {
          date: "2024-05-12",
          type: "other_car_accident_list",
          lossAmount: null,
          description:
            "3 · amount · component · insurance_amount · 607만원 · insurance_money · false · true · painting · repair_estimate_amount · reserve_amount · repair_estimate · wage",
        },
      ],
      2018,
      "South Korea",
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.type).toBe("Other vehicle accident");
    expect(out[0]?.description ?? "").toMatch(/6,?070,?000|Insurance payout/i);
    expect(out[0]?.description ?? "").not.toMatch(/insurance_amount|repair_estimate_amount/);
  });
});

describe("sanitizeAccidents for US-origin cars", () => {
  it("drops Korean insurance accident rows", () => {
    const out = sanitizeAccidents(
      [
        {
          date: "2026-02-03",
          type: "insurance",
          country: "KR",
          description: "Korean insurance accident",
          lossAmount: 1_280_000,
          currency: "KRW",
        },
        {
          date: "2024-06-01",
          type: "collision",
          country: "US",
          description: "Front impact",
          lossAmount: 4000,
          currency: "USD",
        },
      ],
      2018,
      "United States",
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.country).toBe("US");
  });
});
