import { describe, expect, it } from "vitest";
import {
  isProtectedApiVinReport,
  needsCarstatLocalLotSpamRepair,
  repairCarstatLocalLotSpamData,
} from "./carstatLocalLotSpamRepair.js";

describe("isProtectedApiVinReport", () => {
  it("protects VHR / USA / GetCar and never marks them eligible for spam repair", () => {
    expect(isProtectedApiVinReport({ dataSource: "carstat_vhr", accidentCount: 200 })).toBe(true);
    expect(isProtectedApiVinReport({ dataSource: "carstat_usa" })).toBe(true);
    expect(isProtectedApiVinReport({ dataSource: "getcarapi" })).toBe(true);
    expect(isProtectedApiVinReport({ vhrReports: [{ htmlUrl: "https://x" }] })).toBe(true);
    expect(isProtectedApiVinReport({}, "Carstat VHR")).toBe(true);
    expect(isProtectedApiVinReport({}, "GetCarAPI")).toBe(true);
    expect(isProtectedApiVinReport({ accidentCount: 200 }, "carstat")).toBe(false);
  });
});

describe("repairCarstatLocalLotSpamData", () => {
  it("skips protected API rows even with absurd accident counts", () => {
    const out = repairCarstatLocalLotSpamData(
      {
        dataSource: "carstat_vhr",
        accidentCount: 500,
        accidents: Array.from({ length: 500 }, () => ({ type: "auction", date: "2020-01-01" })),
      },
      "Carstat VHR",
    );
    expect(out.skippedProtected).toBe(true);
    expect(out.changed).toBe(false);
  });

  it("drops auction-lot accident spam and resets accidentCount", () => {
    const accidents = [
      { type: "insurance", date: "2021-01-01", description: "claim" },
      ...Array.from({ length: 120 }, (_, i) => ({
        type: "auction",
        date: `2019-01-${String((i % 28) + 1).padStart(2, "0")}`,
        primaryDamage: "Front End",
      })),
    ];
    const out = repairCarstatLocalLotSpamData({
      country: "us",
      accidentCount: 121,
      accidents,
      mileageHistory: [],
    });
    expect(out.eligible).toBe(true);
    expect(out.changed).toBe(true);
    expect(out.stats.auctionAccidentsDropped).toBe(120);
    expect(out.data.accidentCount).toBe(1);
    expect((out.data.accidents as unknown[]).length).toBe(1);
  });

  it("on KR drops auction accidents + Copart photos when Encar photos exist", () => {
    const out = repairCarstatLocalLotSpamData({
      country: "kr",
      accidentCount: 3,
      accidents: [
        { type: "insurance", date: "2022-01-01" },
        { type: "auction", date: "2021-01-01", primaryDamage: "Side" },
        { type: "auction", date: "2020-01-01", primaryDamage: "Rear" },
      ],
      photos: [
        "https://ci.encar.com/carpicture/a.jpg",
        "https://cs.copart.com/v1/AUTH/x/photo.jpg",
        "https://www.iaai.com/images/1.jpg",
      ],
      mileageHistory: [
        { date: "2023-01-01", odometer: 50_000, unit: "km", source: "listing" },
        { date: "2022-01-01", odometer: 80_000, unit: "km", source: "na_auction" },
      ],
      registryHistory: [
        { date: "2023-06-01", type: "inspection", title: "Inspect", mileage: 52_000 },
      ],
    });
    expect(out.changed).toBe(true);
    expect(out.stats.auctionAccidentsDropped).toBe(2);
    expect(out.data.accidentCount).toBe(1);
    const photos = out.data.photos as string[];
    expect(photos).toEqual(["https://ci.encar.com/carpicture/a.jpg"]);
    expect(out.stats.naPhotosDropped).toBeGreaterThan(0);
  });

  it("does not rewrite a clean local row with a few real accidents", () => {
    const data = {
      country: "us",
      accidentCount: 2,
      accidents: [
        { type: "insurance", date: "2021-01-01" },
        { type: "insurance", date: "2020-01-01" },
      ],
      photos: ["https://example.com/a.jpg"],
    };
    expect(needsCarstatLocalLotSpamRepair(data)).toBe(false);
    const out = repairCarstatLocalLotSpamData(data, "carstat");
    expect(out.eligible).toBe(false);
    expect(out.changed).toBe(false);
  });
});
