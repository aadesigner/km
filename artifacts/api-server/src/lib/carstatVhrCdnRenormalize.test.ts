import { describe, expect, it } from "vitest";
import {
  carstatVhrFixFingerprint,
  extractCatalogVhrJsonUrls,
} from "./carstatVhrCdnRenormalize.js";

describe("carstatVhrCdnRenormalize helpers", () => {
  it("extracts unique jsonUrls from vhrReports + vhrReport", () => {
    const urls = extractCatalogVhrJsonUrls({
      vhrReports: [
        { sourceId: 2, jsonUrl: "https://v-h-r.b-cdn.net/a.json" },
        { sourceId: 68, jsonUrl: "https://v-h-r.b-cdn.net/a.json" },
        { sourceId: 4, jsonUrl: " https://v-h-r.b-cdn.net/b.json " },
        { sourceId: 5, jsonUrl: null },
      ],
      vhrReport: { sourceId: 2, jsonUrl: "https://v-h-r.b-cdn.net/c.json" },
    });
    expect(urls).toEqual([
      "https://v-h-r.b-cdn.net/a.json",
      "https://v-h-r.b-cdn.net/b.json",
      "https://v-h-r.b-cdn.net/c.json",
    ]);
  });

  it("fingerprint changes when photos / accidents / odometer / stolen change", () => {
    const base = {
      isStolen: true,
      odometer: 90000,
      photos: ["https://x/a.jpg", "https://x/wrong.jpg"],
      accidents: [
        { type: "total_loss", date: "2020-01-01", title: "A" },
        { type: "total_loss", date: "2020-01-02", title: "B" },
      ],
      mileageHistory: [
        { date: "2020-01-01", odometer: 1000 },
        { date: "2021-01-01", odometer: 999999 },
      ],
    };
    const fixed = {
      isStolen: false,
      odometer: 45000,
      photos: ["https://x/a.jpg"],
      accidents: [{ type: "total_loss", date: "2020-01-01", title: "A" }],
      mileageHistory: [{ date: "2021-01-01", odometer: 45000 }],
    };
    expect(carstatVhrFixFingerprint(base)).not.toBe(carstatVhrFixFingerprint(fixed));
    expect(carstatVhrFixFingerprint(fixed)).toBe(carstatVhrFixFingerprint({ ...fixed }));
  });

  it("fingerprint changes when registry titles / mileage are fixed", () => {
    const hangul = {
      registryHistory: [
        {
          date: "2020-02-01",
          type: "event",
          title: "자동차 검사 완료",
          mileage: null,
        },
      ],
      mileageHistory: [],
    };
    const fixed = {
      registryHistory: [
        {
          date: "2020-02-01",
          type: "inspection",
          title: "Car inspection completed",
          mileage: 66075,
        },
      ],
      mileageHistory: [{ date: "2020-02-01", odometer: 66075 }],
    };
    expect(carstatVhrFixFingerprint(hangul)).not.toBe(carstatVhrFixFingerprint(fixed));
  });
});
