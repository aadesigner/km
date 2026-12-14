import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.DATABASE_URL = process.env.DATABASE_URL ?? "postgres://localhost:5432/kmcheck_test";
});

import {
  extractLocalRepairPartExtras,
  pushRepairPartExtra,
  repairPartCategoryFromAction,
} from "./carstatLocalRepairParts";
import { normalizeCarstatResponse } from "./vinService";

describe("carstatLocalRepairParts", () => {
  it("categorizes paint / replace / sheet metal actions", () => {
    expect(repairPartCategoryFromAction(["repainted"])).toBe("paint");
    expect(repairPartCategoryFromAction(["replaced"])).toBe("replace");
    expect(repairPartCategoryFromAction(["sheet metal"])).toBe("sheet_metal");
    expect(repairPartCategoryFromAction(["repaired"])).toBe("repair");
  });

  it("merges duplicate part names into one kr_parts_* value", () => {
    const extras: Array<{ key?: string | null; label: string; value: string; observedAt?: string | null }> = [];
    pushRepairPartExtra(extras, "paint", "Front Bumper");
    pushRepairPartExtra(extras, "paint", "front bumper");
    pushRepairPartExtra(extras, "paint", "Hood");
    expect(extras).toHaveLength(1);
    expect(extras[0]?.key).toBe("kr_parts_paint");
    expect(extras[0]?.value).toBe("Front Bumper; Hood");
  });

  it("maps standardized inspections checked_items into kr_parts_*", () => {
    const extras = extractLocalRepairPartExtras(
      {
        inspections: [{
          inspected_at: "2024-06-01T10:00:00Z",
          checked_items: [
            {
              result_key: "issue",
              part_key: "fender_front_passenger",
              part_label: "Front fender right",
              block_key: "exterior",
              visual_map_id: "body_map",
              issue_type_keys: ["replaced"],
            },
            {
              result_key: "ok",
              part_key: "hood",
              part_label: "Hood",
              visual_map_id: "body_map",
            },
            {
              result_key: "issue",
              part_key: "engine_idle",
              part_label: "Engine idle",
              block_key: "powertrain",
              issue_type_keys: ["leak"],
            },
          ],
        }],
      },
      [],
    );

    expect(extras?.some((e) => e.key === "kr_parts_replace")).toBe(true);
    expect(extras?.find((e) => e.key === "kr_parts_replace")?.value).toMatch(/Front.*Fender|Fender.*Right/i);
    expect(JSON.stringify(extras)).not.toMatch(/engine/i);
  });

  it("maps Encar body_panels and panel status maps", () => {
    const extras = extractLocalRepairPartExtras(
      {},
      [{
        details: {
          inspect: {
            body_panels: [
              { part: "front_bumper", action: "repainted" },
              { part: "rear_right_door", action: "replaced" },
              { part: "hood", action: "original" },
            ],
          },
          inspect_outer: {
            inspection_date: "2024-09-18",
            panels: {
              hood: "original",
              left_front_fender: "repainted",
              roof: "original",
            },
          },
        },
      }],
    );

    expect(extras?.find((e) => e.key === "kr_parts_paint")?.value).toMatch(/Front Bumper/i);
    expect(extras?.find((e) => e.key === "kr_parts_paint")?.value).toMatch(/Front.*Fender|Left.*Fender/i);
    expect(extras?.find((e) => e.key === "kr_parts_replace")?.value).toMatch(/Door/i);
    expect(extras?.every((e) => !/hood/i.test(e.value) || !/original/i.test(e.value))).toBe(true);
  });

  it("does not invent panels from accident_summary flags alone", () => {
    const extras = extractLocalRepairPartExtras(
      {},
      [{
        details: {
          inspect: {
            accident_summary: {
              accident: "doesn't exist",
              exterior2rank: "yes",
              simple_repair: "yes",
              main_framework: "doesn't exist",
            },
          },
        },
      }],
    );
    expect(extras).toBeUndefined();
  });
});

describe("normalizeCarstatResponse body diagram", () => {
  it("emits vehicleExtras kr_parts_* when local inspections have body damage", () => {
    const normalized = normalizeCarstatResponse({
      year: 2018,
      vin: "KMHXXBODYDIAGRAM01",
      manufacturer: { name: "Hyundai" },
      model: { name: "Sonata" },
      inspections: [{
        inspected_at: "2023-05-10T00:00:00Z",
        checked_items: [{
          result_key: "issue",
          part_key: "front_fender_r",
          part_label: "Front fender right",
          visual_map_id: "body_map",
          issue_type_keys: ["paint"],
        }],
      }],
      lots: [{
        domain: { name: "encar_com" },
        odometer: { km: 80_000 },
        location: { country: { iso: "kr", name: "kr" } },
        details: {
          insurance_v2: { ownerChangeCnt: 1, accidents: [] },
        },
      }],
    });

    expect(normalized.vehicleExtras?.some((e) => e.key === "kr_parts_paint")).toBe(true);
    expect(normalized.vehicleExtras?.find((e) => e.key === "kr_parts_paint")?.value).toMatch(/Fender/i);
  });

  it("omits vehicleExtras when no panel damage is present", () => {
    const normalized = normalizeCarstatResponse({
      year: 2018,
      vin: "KMHXXBODYDIAGRAM02",
      manufacturer: { name: "Hyundai" },
      model: { name: "Sonata" },
      lots: [{
        domain: { name: "encar_com" },
        odometer: { km: 80_000 },
        location: { country: { iso: "kr", name: "kr" } },
        details: {
          inspect: {
            accident_summary: {
              accident: "doesn't exist",
              simple_repair: "yes",
            },
          },
          insurance_v2: { ownerChangeCnt: 0 },
        },
      }],
    });

    expect(normalized.vehicleExtras?.some((e) => /^kr_parts_/.test(e.key ?? ""))).toBeFalsy();
  });
});
