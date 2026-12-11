import { describe, expect, it } from "vitest";
import {
  normalizeDamagePartLabel,
  parseCarDamageFromRepairExtras,
  zonesForPart,
} from "./car-damage-zones";

describe("zonesForPart", () => {
  it("maps interleaved rear/front + left/right word orders", () => {
    expect(zonesForPart("Rear right fender")).toEqual(["rear_fender_r"]);
    expect(zonesForPart("Right rear fender")).toEqual(["rear_fender_r"]);
    expect(zonesForPart("Rear fender right")).toEqual(["rear_fender_r"]);
    expect(zonesForPart("Front right fender")).toEqual(["front_fender_r"]);
    expect(zonesForPart("Rear right door")).toEqual(["rear_door_r"]);
    expect(zonesForPart("Front left door")).toEqual(["front_door_l"]);
    expect(zonesForPart("Rear right bumper")).toEqual(["rear_bumper"]);
    expect(zonesForPart("Front bumper")).toEqual(["front_bumper"]);
  });

  it("maps inspection part_keys and parenthetical sides", () => {
    expect(zonesForPart("rear_fender_r")).toEqual(["rear_fender_r"]);
    expect(zonesForPart("Rear Fender R")).toEqual(["rear_fender_r"]);
    expect(zonesForPart("Front fender (right)")).toEqual(["front_fender_r"]);
    expect(zonesForPart("Quarter panel left")).toEqual(["rear_fender_l"]);
    expect(zonesForPart("passenger-side fender")).toEqual(["front_fender_r"]);
  });

  it("does not invent zones for empty / non-body text", () => {
    expect(zonesForPart("")).toEqual([]);
    expect(zonesForPart("TPMS sensor")).toEqual([]);
    expect(zonesForPart("Door handle")).toEqual([]);
  });
});

describe("parseCarDamageFromRepairExtras", () => {
  it("dedupes the same panel across repair/paint/replace rows", () => {
    expect(normalizeDamagePartLabel("Trunk / tailgateRepaired")).toBe("Trunk / tailgate Repaired");
    const hits = parseCarDamageFromRepairExtras([
      {
        key: "kr_parts_repair",
        label: "Repair parts · Repair",
        value: "Trunk interior (repair); Trunk / tailgateRepaired",
      },
      {
        key: "kr_parts_paint",
        label: "Repair parts · Paint",
        value: "Trunk interior (painting)",
      },
      {
        key: "kr_parts_replace",
        label: "Repair parts · Replace",
        value: "Trunk interior (replacement)",
      },
    ]);
    const trunk = hits.find((h) => h.zone === "trunk");
    expect(trunk).toBeTruthy();
    expect(trunk!.labels.filter((l) => /trunk interior/i.test(l))).toHaveLength(1);
    expect(trunk!.labels.some((l) => /tailgate\s+Repaired/i.test(l))).toBe(true);
  });

  it("maps Korea repair part rows onto body zones with severity", () => {
    const hits = parseCarDamageFromRepairExtras([
      {
        key: "kr_parts_paint",
        label: "Repair parts · Paint",
        value: "Front bumper surface repair (painting); Rear door (left) surface repair (painting)",
      },
      {
        key: "kr_parts_replace",
        label: "Repair parts · Replace",
        value: "Front door (left) (replace); Rear bumper assembly (replacement)",
      },
      {
        key: "kr_parts_sheet_metal",
        label: "Repair parts · Sheet Metal",
        value: "Rear Quarter Panel (Fuel Filler Side | Rear Fender | Outer) (Left) (Sheet Metal)",
      },
      {
        key: "kr_parts_all",
        label: "All repaired parts",
        value: "Should be ignored when category rows exist",
      },
    ]);

    const byZone = Object.fromEntries(hits.map((h) => [h.zone, h.severity]));
    expect(byZone.front_bumper).toBe("paint");
    expect(byZone.rear_door_l).toBe("paint");
    expect(byZone.front_door_l).toBe("replace");
    expect(byZone.rear_bumper).toBe("replace");
    expect(byZone.rear_fender_l).toBe("sheet_metal");
  });

  it("maps interleaved word orders like Rear right fender to the rear zone (not front)", () => {
    const hits = parseCarDamageFromRepairExtras([
      {
        key: "kr_parts_replace",
        label: "Repair parts · Replace",
        value: "Rear right fender; Right rear fender; Rear fender right; Front right fender; Rear right door",
      },
    ]);
    const zones = hits.map((h) => h.zone).sort();
    expect(zones).toContain("rear_fender_r");
    expect(zones).toContain("front_fender_r");
    expect(zones).toContain("rear_door_r");
    const rearFender = hits.find((h) => h.zone === "rear_fender_r");
    expect(rearFender?.labels.some((l) => /rear\s+right\s+fender/i.test(l))).toBe(true);
    expect(hits.some((h) => h.zone === "front_fender_r" && h.labels.some((l) => /^rear\b/i.test(l)))).toBe(false);
  });

  it("maps inspection-style kr_parts rows (typical VHR source 4 output)", () => {
    const hits = parseCarDamageFromRepairExtras([
      {
        key: "kr_parts_paint",
        label: "Repair parts · Paint",
        value: "Front Bumper; Hood",
      },
      {
        key: "kr_parts_replace",
        label: "Repair parts · Replace",
        value: "Rear Right Fender; Rear Fender R",
      },
      {
        key: "kr_parts_repair",
        label: "Repair parts · Repair",
        value: "Front Door Left; Side Sill Right",
      },
    ]);

    expect(hits.find((h) => h.zone === "front_bumper")?.severity).toBe("paint");
    expect(hits.find((h) => h.zone === "hood")?.severity).toBe("paint");
    expect(hits.find((h) => h.zone === "rear_fender_r")?.severity).toBe("replace");
    expect(hits.find((h) => h.zone === "front_door_l")?.severity).toBe("repair");
    expect(hits.find((h) => h.zone === "side_sill_r")?.severity).toBe("repair");
    expect(hits.some((h) => h.zone === "front_fender_r")).toBe(false);
  });

  it("is safe with bad / empty extras (no throw, empty hits)", () => {
    expect(parseCarDamageFromRepairExtras(null)).toEqual([]);
    expect(parseCarDamageFromRepairExtras(undefined)).toEqual([]);
    expect(parseCarDamageFromRepairExtras([])).toEqual([]);
    expect(
      parseCarDamageFromRepairExtras([
        null as unknown as { key: string },
        { key: "kr_parts_paint", label: "Repair parts · Paint", value: null as unknown as string },
        { key: "other", label: "Something", value: "Front bumper" },
      ]),
    ).toEqual([]);
  });
});
