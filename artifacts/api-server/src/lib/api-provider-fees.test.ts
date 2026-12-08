import { describe, expect, it } from "vitest";
import {
  estimateApiFeeEurFromLookup,
  estimateNetProfitEur,
} from "./api-provider-fees.js";

describe("estimateApiFeeEurFromLookup", () => {
  it("returns 0 for cache hits", () => {
    expect(estimateApiFeeEurFromLookup({
      providerName: "carstat",
      fromCache: true,
      status: "complete",
      data: { make: "BMW", mileageHistory: [{ km: 1 }] },
    })).toBe(0);
  });

  it("returns 0 for pending_manual fulfillments", () => {
    expect(estimateApiFeeEurFromLookup({
      providerName: "carstat_vhr",
      fromCache: false,
      status: "pending_manual",
      data: {
        dataSource: "carstat_vhr",
        vhrReports: [{ sourceId: 68 }],
      },
    })).toBe(0);
  });

  it("charges 0.5 for classic carstat local", () => {
    expect(estimateApiFeeEurFromLookup({
      providerName: "carstat",
      fromCache: false,
      status: "complete",
      data: { make: "Audi", mileageHistory: [{ km: 10 }] },
    })).toBe(0.5);
  });

  it("charges 1 for USA carstat", () => {
    expect(estimateApiFeeEurFromLookup({
      providerName: "carstat_usa",
      fromCache: false,
      status: "complete",
      data: { dataSource: "carstat_usa", make: "Ford" },
    })).toBe(1);
  });

  it("charges VHR sources: 0.5 each + 2.5 for Korean insurance", () => {
    expect(estimateApiFeeEurFromLookup({
      providerName: "carstat_vhr",
      fromCache: false,
      status: "complete",
      data: {
        dataSource: "carstat_vhr",
        vhrReports: [
          { sourceId: 2 },
          { sourceId: 3 },
          { sourceId: 4 },
          { sourceId: 68 },
        ],
      },
    })).toBe(4); // 0.5+0.5+0.5+2.5
  });
});

describe("estimateNetProfitEur", () => {
  it("subtracts processor + API fees", () => {
    expect(estimateNetProfitEur({
      amount: 10,
      processorFeeEur: 0.69,
      apiFeeEur: 2.5,
    })).toBe(6.81);
  });
});
