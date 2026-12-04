import { describe, expect, it } from "vitest";
import { sanitizeRegistryHistoryEvent } from "./report-display";
import {
  parseKoreanPeriodEndIso,
  parseKoreanYmdToIso,
  translateKoreanProviderText,
  translateProviderDate,
} from "./korean-provider-text";
import { historyDateSortKey, sortHistoryNewestFirst } from "./history-sort";

describe("Korean registry date / label cleanup", () => {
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
});
