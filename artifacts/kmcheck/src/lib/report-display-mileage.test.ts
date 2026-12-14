import { describe, expect, it } from "vitest";
import {
  ensureExportMileageHistory,
  ensureExportRegistryEvent,
  ensureInitialRegistrationMileage,
  ensureRegistryMileageHistory,
  isPlausibleFirstRegistrationDate,
  resolveFirstRegistrationDate,
  formatMileageHistorySource,
  sanitizeMileageHistory,
  sanitizeRegistryHistoryEvent,
} from "./report-display";
import { hasMileageRollback } from "./vin-condition-score";

describe("ensureInitialRegistrationMileage", () => {
  it("adds a 1 km first-registration start when year/month is known", () => {
    const out = ensureInitialRegistrationMileage(
      [{ date: "2024-06-01", odometer: 22000, unit: "km", source: "inspection" }],
      { firstRegistrationDate: "2020-03-15", vehicleYear: 2020 },
    );
    expect(out).toHaveLength(2);
    expect(out.some((e) => e.odometer === 1 && e.source === "First registration")).toBe(true);
    expect(out.find((e) => e.odometer === 1)?.date).toBe("2020-03-15");
  });

  it("falls back to model-year-01-01 when only year is known", () => {
    const out = ensureInitialRegistrationMileage(
      [{ date: "2024-06-01", odometer: 22000, unit: "km", source: "inspection" }],
      { vehicleYear: 2020 },
    );
    expect(out.find((e) => e.odometer === 1)?.date).toBe("2020-01-01");
  });

  it("accepts year-month first registration (YYYY-MM)", () => {
    const out = ensureInitialRegistrationMileage(
      [{ date: "2024-06-01", odometer: 22000, unit: "km", source: "inspection" }],
      { firstRegistrationDate: "2019-07", vehicleYear: 2019 },
    );
    expect(out.find((e) => e.odometer === 1)?.date).toBe("2019-07-01");
  });

  it("still invents a sole 1 km row when history is empty but year is known", () => {
    const out = ensureInitialRegistrationMileage([], { vehicleYear: 2020 });
    expect(out).toEqual([
      { date: "2020-01-01", odometer: 1, unit: "km", source: "First registration" },
    ]);
  });

  it("relabels an existing 1 km reading", () => {
    const out = ensureInitialRegistrationMileage(
      [{ date: "2020-03-15", odometer: 1, unit: "km", source: "export" }],
      { firstRegistrationDate: "2020-03-15" },
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.source).toBe("First registration");
  });

  it("replaces late KR first-registration 1 km with model-year start (MY2016 → 2019)", () => {
    const out = ensureInitialRegistrationMileage(
      [
        { date: "2017-06-01", odometer: 20_000, unit: "km", source: "Korean inspection" },
        { date: "2019-04-01", odometer: 1, unit: "km", source: "First registration" },
      ],
      { firstRegistrationDate: "2019-04-01", vehicleYear: 2016 },
    );
    expect(out.some((e) => Number(e.odometer) === 1 && e.date?.startsWith("2019"))).toBe(false);
    expect(out.some((e) => Number(e.odometer) === 1 && e.date === "2016-01-01")).toBe(true);
    expect(hasMileageRollback(out)).toBe(false);
  });
});

describe("resolveFirstRegistrationDate", () => {
  it("reads registry first_registration", () => {
    expect(
      resolveFirstRegistrationDate([{ type: "first_registration", date: "2019-04-01" }]),
    ).toBe("2019-04-01");
  });

  it("rejects first registration outside model-year ±1", () => {
    expect(isPlausibleFirstRegistrationDate("2019-04-01", 2016)).toBe(false);
    expect(isPlausibleFirstRegistrationDate("2016-04-01", 2016)).toBe(true);
    expect(isPlausibleFirstRegistrationDate("2017-01-01", 2016)).toBe(true);
    expect(
      resolveFirstRegistrationDate(
        [{ type: "first_registration", date: "2019-04-01" }],
        null,
        2016,
      ),
    ).toBeNull();
  });
});

describe("formatMileageHistorySource", () => {
  it("localizes first registration", () => {
    const t = (k: string) => (k === "registry_field_first_registration" ? "First registration" : k);
    expect(formatMileageHistorySource("First registration", t)).toBe("First registration");
    expect(formatMileageHistorySource("Initial registration", t)).toBe("First registration");
  });

  it("localizes insurance / export / used-car-mall sources", () => {
    const dict: Record<string, string> = {
      provider_mileage_source_insurance: "Kompani sigurimi makinash",
      provider_mileage_source_used_car_mall: "Treg makinash të përdorura",
      registry_type_export: "Deklarata e eksportit",
    };
    const t = (k: string) => dict[k] ?? k;
    expect(formatMileageHistorySource("Car insurance company", t)).toBe("Kompani sigurimi makinash");
    expect(formatMileageHistorySource("Used car shopping mall", t)).toBe("Treg makinash të përdorura");
    expect(formatMileageHistorySource("Export declaration", t)).toBe("Deklarata e eksportit");
  });

  it("localizes bare inspection source", () => {
    const t = (k: string) => (k === "provider_inspection" ? "Inspektim" : k);
    expect(formatMileageHistorySource("inspection", t)).toBe("Inspektim");
    expect(formatMileageHistorySource("Inspection", t)).toBe("Inspektim");
  });

  it("labels reasonless latest mileage as Latest, not Sale listing", () => {
    const t = (k: string) => {
      if (k === "latest") return "Më i fundit";
      if (k === "provider_mileage_source_sale_listing") return "Listim shitjeje";
      return k;
    };
    expect(formatMileageHistorySource("Sale listing", t, { isLatest: true })).toBe("Më i fundit");
    expect(formatMileageHistorySource("listing", t, { isLatest: true })).toBe("Më i fundit");
    expect(formatMileageHistorySource("Sale listing", t)).toBe("Listim shitjeje");
    expect(formatMileageHistorySource("Korean inspection", t, { isLatest: true })).toBe(
      "Korean inspection",
    );
  });
});

describe("ensureRegistryMileageHistory", () => {
  it("does not mirror implausible first-registration 1 km into mileage", () => {
    const out = ensureRegistryMileageHistory(
      [{ date: "2017-06-01", odometer: 20_000, unit: "km", source: "Korean inspection" }],
      [
        {
          date: "2019-04-01",
          type: "first_registration",
          title: "First registration",
          mileage: 1,
        },
      ],
      2016,
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.odometer).toBe(20_000);
    expect(
      sanitizeRegistryHistoryEvent(
        {
          date: "2019-04-01",
          type: "first_registration",
          title: "First registration",
          mileage: 1,
        },
        { vehicleYear: 2016 },
      ),
    ).toBeNull();
  });

  it("adds dated Korean registry km into the mileage timeline", () => {
    const out = ensureRegistryMileageHistory(
      [{ date: "2025-12-20", odometer: 156_676, unit: "km", source: "listing" }],
      [
        { date: "2024-02-24", type: "inspection", title: "Car inspection completed", mileage: 77_675 },
        { date: "2023-06-01", type: "owner_change", title: "Owner change", mileage: 62_100 },
        { date: null, type: "inspection", title: "No date", mileage: 50_000 },
      ],
    );
    expect(out.some((e) => e.odometer === 77_675 && e.source === "Korean inspection")).toBe(true);
    expect(out.some((e) => e.odometer === 62_100 && e.source === "Korean ownership")).toBe(true);
    expect(out.some((e) => e.odometer === 50_000)).toBe(false);
  });

  it("does not duplicate an existing odometer reading", () => {
    const out = ensureRegistryMileageHistory(
      [{ date: "2024-02-24", odometer: 77_675, unit: "km", source: "Korean inspection" }],
      [{ date: "2024-02-24", type: "inspection", mileage: 77_675 }],
    );
    expect(out).toHaveLength(1);
  });

  it("replaces a later listing scrape of the same km with Korean ownership date", () => {
    const out = ensureRegistryMileageHistory(
      [{ date: "2026-03-10", odometer: 180_000, unit: "km", source: "Sale listing" }],
      [{ date: "2025-06-15", type: "owner_change", title: "Owner change", mileage: 180_000 }],
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.source).toBe("Korean ownership");
    expect(out[0]?.date).toBe("2025-06-15");
    expect(out[0]?.odometer).toBe(180_000);
  });

  it("parses Hangul 주행거리 from registry subtitle when mileage field is missing", () => {
    const out = ensureRegistryMileageHistory(
      [],
      [
        {
          date: "2020-02-01",
          type: "inspection",
          title: "자동차 검사 완료",
          subtitle: "종합검사(경과) · 주행거리 66,075km",
        },
        {
          date: "2018-06-01",
          type: "owner_change",
          title: "당사자 거래이전",
          subtitle: "당사자 거래이전 · 주행거리 34,020km",
        },
      ],
    );
    expect(out.some((e) => e.odometer === 66_075 && e.source === "Korean inspection")).toBe(true);
    expect(out.some((e) => e.odometer === 34_020 && e.source === "Korean ownership")).toBe(true);
  });

  it("does not treat dates, periods, or won amounts as mileage", () => {
    const out = ensureRegistryMileageHistory(
      [],
      [
        {
          date: "2018-06-01",
          type: "owner_change",
          title: "Owner change",
          subtitle: "미가입 기간: 2016년 12월 ~ 2018년 06월",
        },
        {
          date: "2019-01-01",
          type: "inspection",
          title: "Car inspection completed",
          subtitle: "총 461만원",
        },
        {
          date: "2020-02-01",
          type: "inspection",
          title: "Car inspection completed",
          subtitle: "February 2020",
        },
        {
          date: "2020-03-01",
          type: "owner_change",
          title: "Owner change",
          subtitle: "서울특별시 강남구",
          details: [{ label: "Date of change", value: "2018-06-15" }],
        },
      ],
    );
    expect(out).toEqual([]);
  });
});

describe("sanitizeMileageHistory listing price", () => {
  it("strips sale price and lot chips from listing mileage rows", () => {
    const out = sanitizeMileageHistory([
      {
        date: "2025-12-20",
        odometer: 156_676,
        unit: "km",
        source: "listing",
        auctionPrice: 8196,
        condition: "Run & Drives",
      },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]?.source).toBe("Sale listing");
    expect(out[0]?.auctionPrice).toBeNull();
    expect(out[0]?.condition).toBeNull();
    expect(out[0]?.odometer).toBe(156_676);
  });

  it("strips legacy Carstat lots that omit source but still carry sale chips", () => {
    const out = sanitizeMileageHistory([
      {
        date: null,
        odometer: 137_498,
        unit: "km",
        auctionPrice: 9597,
        condition: "run_and_drives",
        lotStatus: "sold",
      },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]?.source).toBe("Sale listing");
    expect(out[0]?.auctionPrice).toBeNull();
    expect(out[0]?.condition).toBeNull();
    expect(out[0]?.lotStatus).toBeNull();
    expect(out[0]?.odometer).toBe(137_498);
  });
});

describe("ensureExportMileageHistory / ensureExportRegistryEvent", () => {
  const exportExtras = [
    { key: "kr_export_date", label: "Export date", value: "2024.06.15", observedAt: "2024.06.15" },
    {
      key: "kr_export_mileage",
      label: "Export mileage",
      value: "214,408 km",
      observedAt: "2024.06.15",
    },
  ];

  it("adds export km to mileage history when extras have date + km", () => {
    const out = ensureExportMileageHistory(
      [{ date: "2024-04-15", odometer: 200_000, unit: "km", source: "Car insurance company" }],
      exportExtras,
    );
    expect(out.some((e) => e.odometer === 214_408 && e.source === "Export declaration")).toBe(true);
    expect(out.find((e) => e.odometer === 214_408)?.date).toBe("2024-06-15");
  });

  it("does not invent a mileage row from undated export km", () => {
    const out = ensureExportMileageHistory(
      [{ date: "2024-04-15", odometer: 200_000, unit: "km", source: "Car insurance company" }],
      [{ key: "kr_export_mileage", label: "Export mileage", value: "214,408 km" }],
    );
    expect(out.some((e) => e.odometer === 214_408)).toBe(false);
  });

  it("creates a Korean registry export card from dated extras", () => {
    const out = ensureExportRegistryEvent(
      [{ date: "2024-01-01", type: "insurance_event", title: "Car insurance company" }],
      null,
      exportExtras,
    );
    const exportRow = out.find((e) => e.type === "export");
    expect(exportRow?.date).toBe("2024-06-15");
    expect(exportRow?.mileage).toBe(214_408);
    expect(exportRow?.title).toBe("Export declaration");
  });

  it("reads export date from mileage extra observedAt when date row is missing", () => {
    const out = ensureExportRegistryEvent([], null, [
      {
        key: "kr_export_mileage",
        label: "Export mileage",
        value: "214,408 km",
        observedAt: "2024-06-15",
      },
    ]);
    expect(out.some((e) => e.type === "export" && e.mileage === 214_408 && e.date === "2024-06-15")).toBe(
      true,
    );
  });
});
