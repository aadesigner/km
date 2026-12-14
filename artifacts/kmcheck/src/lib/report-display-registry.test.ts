import { describe, expect, it } from "vitest";
import { sanitizeRecallHistory, sanitizeRegistryHistoryEvent } from "./report-display";
import {
  parseKoreanPeriodEndIso,
  parseKoreanYmdToIso,
  translateKoreanProviderText,
  translateProviderDate,
} from "./korean-provider-text";
import { historyDateSortKey, sortHistoryNewestFirst } from "./history-sort";

describe("Korean registry date / label cleanup", () => {
  it("keeps previously-good English registry titles intact", () => {
    const t = (k: string) => k;
    // Already-English strings must not be mangled by Hangul maps / glue fixes.
    expect(translateKoreanProviderText(t, "Car inspection completed")).toBe("Car inspection completed");
    expect(translateKoreanProviderText(t, "Owner change")).toBe("Owner change");
    expect(translateKoreanProviderText(t, "Change registration")).toBe("Change registration");
    expect(translateKoreanProviderText(t, "New car delivery")).toBe("New car delivery");
    expect(translateKoreanProviderText(t, "Transfer of transactions between parties")).toBe(
      "Transfer of transactions between parties",
    );
    expect(translateKoreanProviderText(t, "Insurance processing after damage to my car")).toBe(
      "Insurance processing after damage to my car",
    );
    expect(translateKoreanProviderText(t, "Driving distance during inspection")).toBe(
      "Driving distance during inspection",
    );
    expect(translateKoreanProviderText(t, "Date of change")).toBe("Date of change");
    expect(translateKoreanProviderText(t, "Periodic inspection")).toBe("Periodic inspection");
    expect(translateKoreanProviderText(t, "Comprehensive inspection (overdue)")).toBe(
      "Comprehensive inspection (overdue)",
    );
  });

  it("parses Korean YMD and period ends", () => {
    expect(parseKoreanYmdToIso("2013년 12월 10일")).toBe("2013-12-10");
    expect(parseKoreanYmdToIso("2018년 06월")).toBe("2018-06-01");
    expect(parseKoreanPeriodEndIso("미가입 기간: 2016년 12월 ~ 2018년 06월")).toBe("2018-06-01");
  });

  it("localizes Korean dates to English", () => {
    expect(translateProviderDate("2019년 03월 25일", "en")).toMatch(/March/);
    expect(translateProviderDate("2019년 03월 25일", "en")).toMatch(/2019/);
  });

  it("translates Hangul registry field labels", () => {
    const t = (k: string) => k;
    expect(translateKoreanProviderText(t, "제작국가")).toBe("Production country");
    expect(translateKoreanProviderText(t, "발생일자")).toBe("Date of occurrence");
    expect(translateKoreanProviderText(t, "입고일자")).toBe("Intake date");
    expect(translateKoreanProviderText(t, "총 수리비")).toBe("Total repair cost");
    expect(translateKoreanProviderText(t, "정비업체")).toBe("Maintenance shop");
    expect(translateKoreanProviderText(t, "신차 정가")).toBe("New car list price");
    expect(translateKoreanProviderText(t, "최초등록일")).toBe("First registration date");
    expect(translateKoreanProviderText(t, "독일")).toBe("Germany");
    expect(translateKoreanProviderText(t, "검사일자")).toBe("Inspection date");
    expect(translateKoreanProviderText(t, "검사시 Driving distance")).toBe(
      "Driving distance during inspection",
    );
    expect(translateKoreanProviderText(t, "검사구분")).toBe("Inspection category");
    expect(translateKoreanProviderText(t, "검사소")).toBe("Inspection station");
    expect(translateKoreanProviderText(t, "변경일자")).toBe("Date of change");
    expect(translateKoreanProviderText(t, "변경시 Driving distance")).toBe(
      "Driving distance when changing",
    );
    expect(translateKoreanProviderText(t, "거래유형")).toBe("Transaction type");
    expect(translateKoreanProviderText(t, "현대자동차공업주식회사-동두천")).toBe(
      "현대자동차공업 Co., Ltd.-동두천",
    );
  });

  it("copies inspection km into mileage when date is only on 검사일자", async () => {
    const { ensureRegistryMileageHistory } = await import("./report-display");
    const out = ensureRegistryMileageHistory(
      [],
      [
        {
          type: "inspection",
          title: "Inspection completed",
          subtitle: "Periodic inspection",
          date: null,
          mileage: 49_837,
          details: [
            { label: "검사일자", value: "December 11, 2017" },
            { label: "검사시 Driving distance", value: "49,837 km" },
            { label: "검사구분", value: "Periodic Inspection" },
            { label: "검사소", value: "현대자동차공업주식회사-동두천" },
          ],
        },
      ],
    );
    expect(out.some((e) => e.odometer === 49_837 && e.date === "2017-12-11")).toBe(true);
    expect(out.some((e) => e.source === "Korean inspection")).toBe(true);
  });

  it("copies owner-change km into mileage when date is only on 변경일자", async () => {
    const { ensureRegistryMileageHistory } = await import("./report-display");
    const out = ensureRegistryMileageHistory(
      [],
      [
        {
          type: "owner_change",
          title: "Owner change",
          subtitle: "Transfer between parties",
          date: null,
          mileage: 34_020,
          details: [
            { label: "변경일자", value: "December 16, 2016" },
            { label: "변경시 Driving distance", value: "34,020 km" },
            { label: "거래유형", value: "Transfer between parties" },
          ],
        },
      ],
    );
    expect(out.some((e) => e.odometer === 34_020 && e.date === "2016-12-16")).toBe(true);
    expect(out.some((e) => e.source === "Korean ownership")).toBe(true);
  });

  it("promotes detail occurrence/intake dates onto the card date", () => {
    const insurance = sanitizeRegistryHistoryEvent({
      type: "insurance_event",
      title: "Insurance processing after damage to my car",
      subtitle: "총 461만원",
      date: null,
      details: [
        { label: "발생일자", value: "2019년 03월 25일" },
        { label: "처리유형", value: "Own vehicle accident" },
        { label: "총 수리비", value: "4,610,000 won" },
      ],
    });
    expect(insurance?.date).toBe("2019-03-25");

    const repair = sanitizeRegistryHistoryEvent({
      type: "inspection",
      title: "Simple repair history",
      subtitle: "Driving distance 61,074km",
      date: null,
      mileage: 61_074,
      details: [
        { label: "입고일자", value: "2019년 03월 25일" },
        { label: "완료일자", value: "2019년 03월 30일" },
        { label: "Mileage at inspection", value: "61,074 km" },
      ],
    });
    expect(repair?.date).toBe("2019-03-25");
  });

  it("hides implausible new-car list prices and delivery-price None noise", () => {
    const delivery = sanitizeRegistryHistoryEvent({
      type: "new_car_delivery",
      title: "New car delivery (corporate purchase)",
      subtitle: "서울특별시 강남구 · New car delivery price information None",
      date: "2013-12-13",
      details: [
        { label: "신차 정가", value: "10,230" },
        { label: "제작국가", value: "독일" },
        { label: "제작일시", value: "2013년 12월 10일" },
      ],
    });
    expect(delivery?.subtitle).toBe("서울특별시 강남구");
    expect(delivery?.details?.some((d) => /신차|list price/i.test(d.label) && /10,?230/.test(d.value))).toBe(false);
  });

  it("sorts registry with Korean detail dates newest first", () => {
    const sorted = sortHistoryNewestFirst([
      { title: "A", date: "2013-12-13" },
      { title: "B", date: "2019-03-25" },
      { title: "C", date: "2018-06-01" },
    ]);
    expect(sorted.map((e) => e.title)).toEqual(["B", "C", "A"]);
    expect(historyDateSortKey("미가입 기간: 2016년 12월 ~ 2018년 06월")).toBe(
      historyDateSortKey("2018-06-01"),
    );
  });

  it("drops recall shells that only echo the date as subtitle/description", () => {
    const shell = sanitizeRegistryHistoryEvent({
      type: "recall",
      title: "Recall",
      subtitle: "November 29, 2021",
      date: "2021-11-29",
      details: [
        { label: "Recall date", value: "November 29, 2021" },
        { label: "Description", value: "November 29, 2021" },
      ],
    });
    expect(shell).toBeNull();

    // Title itself is the date — still a useless shell.
    expect(sanitizeRegistryHistoryEvent({
      type: "recall",
      title: "November 29, 2021",
      subtitle: null,
      date: "2021-11-29",
      details: [{ label: "Recall date", value: "November 29, 2021" }],
    })).toBeNull();

    const defect =
      "Recall due to the possibility of coolant leakage inside the exhaust gas recirculation cooler.";
    const real = sanitizeRecallHistory([
      {
        type: "recall",
        title: "Recall",
        subtitle: "November 29, 2021",
        date: "2021-11-29",
        details: [
          { label: "Recall date", value: "November 29, 2021" },
          { label: "Description", value: "November 29, 2021" },
        ],
      },
      {
        type: "recall",
        title: "Recall",
        subtitle: defect,
        date: "2021-11-01",
        details: [
          { label: "Recall date", value: "November 2021" },
          { label: "Description", value: defect },
        ],
      },
    ]);
    expect(real).toHaveLength(1);
    expect(real[0]?.subtitle).toContain("coolant leakage");
  });
});
