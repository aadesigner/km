import { describe, expect, it } from "vitest";
import {
  containsCyrillic,
  containsHangul,
  formatInspectionConclusionNotes,
  humanizeInspectionPartKey,
  scrubInspectionVehicleExtras,
  translateKoToEn,
  translateNormalizedReportRuToEn,
  translateRuToEn,
  translateVhrJsonRuToEn,
} from "./carstatVhrRuTranslate.js";

describe("carstatVhrRuTranslate", () => {
  it("detects Cyrillic", () => {
    expect(containsCyrillic("Белый")).toBe(true);
    expect(containsCyrillic("White")).toBe(false);
  });

  it("translates known fuel / color / ownership phrases", () => {
    expect(translateRuToEn("Неэтилированный бензин")).toBe("Unleaded gasoline");
    expect(translateRuToEn("Белый")).toBe("White");
    expect(translateRuToEn("Смена владельца")).toBe("Change of Owner");
    expect(translateRuToEn("Первичная регистрация")).toBe("Initial registration");
    expect(translateRuToEn("Gasoline")).toBe("Gasoline");
  });

  it("translates KR option packages / body type from Carstat RU dumps", () => {
    expect(translateRuToEn("4-дверный седан")).toBe("4-door sedan");
    expect(translateRuToEn("Экспортная декларация")).toBe("Export declaration");
    expect(translateRuToEn("Сиденья из искусственной кожи")).toBe("Artificial leather seats");
    expect(translateRuToEn("пакет Display Audio")).toBe("Display Audio package");
    expect(translateRuToEn("смарт-ключ")).toBe("Smart key");
    expect(translateRuToEn("Навигация (неподтверждено)")).toBe("Navigation (unconfirmed)");
    expect(translateRuToEn("пакет Hyundai SmartSense I (не подтверждено)")).toMatch(
      /Hyundai SmartSense I package \(unconfirmed\)/i,
    );
    expect(translateRuToEn("система обнаружения слепых зон (BSD)")).toMatch(/Blind-spot/i);
    expect(translateRuToEn("Electricпривод багажника")).toMatch(/Electric.*trunk drive/i);
  });

  it("translates Cyrillic on already-normalized report blobs", () => {
    const out = translateNormalizedReportRuToEn({
      bodyType: "4-дверный седан",
      vehicleExtras: [
        { key: "x", label: "Экспортная декларация", value: "Сиденья из искусственной кожи" },
      ],
      mileageHistory: [{ date: "2024-01-01", odometer: 132000, source: "Экспортная декларация" }],
      photos: ["https://example.com/a.jpg"],
    });
    expect(out.bodyType).toBe("4-door sedan");
    expect(out.vehicleExtras?.[0]?.label).toBe("Export declaration");
    expect(out.vehicleExtras?.[0]?.value).toBe("Artificial leather seats");
    expect(out.mileageHistory?.[0]?.source).toBe("Export declaration");
    expect(out.photos?.[0]).toBe("https://example.com/a.jpg");
  });

  it("walks nested VHR-like payloads", () => {
    const out = translateVhrJsonRuToEn({
      source: {
        id: 68,
        sections: [
          {
            type: "korean_insurance",
            items: [
              {
                korea_section: "export_declaration",
                data: {
                  data: {
                    fuel_name: "Неэтилированный бензин",
                    color_name: "Белый",
                    model_name: "Avante",
                  },
                },
              },
              {
                korea_section: "ownership",
                data: {
                  owner_changes: [{ type: "Смена владельца", date: "2025-12-24" }],
                },
              },
            ],
          },
        ],
      },
    });
    const exportData = (out as any).source.sections[0].items[0].data.data;
    expect(exportData.fuel_name).toBe("Unleaded gasoline");
    expect(exportData.color_name).toBe("White");
    expect(exportData.model_name).toBe("Avante");
    expect((out as any).source.sections[0].items[1].data.owner_changes[0].type).toBe(
      "Change of Owner",
    );
  });

  it("translates Korean inspection summary boilerplate", () => {
    expect(containsHangul("조수석휀다")).toBe(true);
    expect(containsHangul("Issue")).toBe(false);
    const out = translateKoToEn(
      "비금속또는 탈부착 가능부품은 점검사항에서 제외되며 중고차특성상 부분판금도색부식은 있을수 있습니다.조수석휀다브라켓교환",
    );
    expect(out).not.toMatch(/[가-힣]/);
    expect(out).toMatch(/Non-metal or detachable parts/i);
    expect(out).toMatch(/Passenger-side fender bracket replaced/i);
  });

  it("translates KOTSA registry titles and mileage labels", () => {
    expect(translateKoToEn("자동차 검사 완료")).toBe("Car inspection completed");
    expect(translateKoToEn("종합검사(경과)")).toBe("Comprehensive inspection (overdue)");
    expect(translateKoToEn("신차 출고(법인 명의)")).toBe("New car delivery (corporate name)");
    expect(translateKoToEn("당사자 거래이전")).toBe("Transfer of transactions between parties");
    expect(translateKoToEn("자차 보험 미가입")).toBe("No car insurance");
    expect(translateKoToEn("내차 피해 발생 후 보험 처리")).toBe(
      "Insurance processing after damage to my car",
    );
    expect(translateKoToEn("정비/repaired 이력")).toBe("Maintenance/repair history");
    expect(translateKoToEn("변경등록")).toBe("Change registration");
    expect(translateKoToEn("정기검사 · 주행거리 49,837km")).toBe(
      "Periodic inspection · Driving distance 49,837km",
    );
  });

  it("formats mixed Korean inspection conclusion notes into English", () => {
    const out = formatInspectionConclusionNotes(
      "외판 : 2 판 · 휠 스크래치: 4개 휠 · 타이어: Front 90% · 누유 있음 : 실린더 블록 엔진 오일 누유 · 앞Door 흠집 · Maintenancerepaired 필요사항 · None — Issue",
    );
    expect(out).not.toMatch(/[가-힣]/);
    expect(out).toMatch(/Exterior panels/i);
    expect(out).toMatch(/2 panels/i);
    expect(out).toMatch(/Wheel scratches/i);
    expect(out).toMatch(/Cylinder block.*engine oil leak/i);
    expect(out).toMatch(/Front door scratch/i);
    expect(out).toMatch(/Maintenance\/repair/i);
    expect(out).not.toMatch(/\bNone\s*[—–-]\s*Issue\b/i);
  });

  it("translates engine / oil pan leak finding values", () => {
    const out = formatInspectionConclusionNotes(
      "실린더 블록 엔진 오일 leak 프런트 케이스 엔진 오일 leak 오일팬 엔진 오일 leak",
    );
    expect(out).not.toMatch(/[가-힣]/);
    expect(out).toMatch(/Cylinder Block engine oil leak/i);
    expect(out).toMatch(/Front Case engine oil leak/i);
    expect(out).toMatch(/Oil Pan engine oil leak/i);
    expect(out).toMatch(/·/);
  });

  it("translates Hangul leak extras on cached normalized reports", () => {
    const out = translateNormalizedReportRuToEn({
      vehicleExtras: [
        {
          key: "engine_block_or_oil_pan_leak",
          label: "Engine Block Or Oil Pan Leak",
          value: "실린더 블록 엔진 오일 leak 프런트 케이스 엔진 오일 leak 오일팬 엔진 오일 leak",
        },
      ],
    });
    expect(out.vehicleExtras?.[0]?.value ?? "").not.toMatch(/[가-힣]/);
    expect(out.vehicleExtras?.[0]?.value ?? "").toMatch(/Cylinder Block/i);
    expect(out.vehicleExtras?.[0]?.value ?? "").toMatch(/Oil Pan/i);
  });

  it("humanizes fender_rear_passenger and drops cached taxonomy marker extras", () => {
    expect(humanizeInspectionPartKey("fender_rear_passenger")).toBe("Rear Right Fender");
    const out = scrubInspectionVehicleExtras({
      vehicleExtras: [
        {
          key: "marker_item-rr-fender",
          label: "Rear Right Fender Marker",
          value: "fender_rear_passenger",
        },
        {
          key: "kr_parts_repair",
          label: "Repair parts · Repair",
          value: "Rear Right Fender",
        },
        {
          key: "some_other",
          label: "Other part",
          value: "door_front_passenger",
        },
      ],
    });
    expect(out.vehicleExtras).toHaveLength(2);
    expect(out.vehicleExtras?.some((x: { key?: string }) => /^marker_/i.test(x.key ?? ""))).toBe(
      false,
    );
    expect(
      (out.vehicleExtras as Array<{ key?: string; value?: string }>).find(
        (x) => x.key === "some_other",
      )?.value,
    ).toBe("Front Right Door");

    // Last-mile also scrubs when the report has no Hangul left.
    const cached = translateNormalizedReportRuToEn({
      vehicleExtras: [
        {
          key: "marker_x",
          label: "Rear Right Fender · marker",
          value: "fender_rear_passenger",
        },
      ],
    });
    expect(cached.vehicleExtras).toHaveLength(0);
  });
});
