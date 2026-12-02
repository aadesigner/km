import { describe, expect, it } from "vitest";
import {
  applyCarstatAccidentConsistencyForServe,
  applyCarstatNotStolenForServe,
  isCarstatSourcedReport,
  untriggerCarstatStolen,
} from "./carstatStolenUntrigger.js";

describe("carstatStolenUntrigger", () => {
  it("detects Carstat VHR / provider / rejects GetCar", () => {
    expect(isCarstatSourcedReport({ dataSource: "carstat_vhr" })).toBe(true);
    expect(isCarstatSourcedReport({ dataSource: "carstat_usa" })).toBe(true);
    expect(isCarstatSourcedReport({ vhrReports: [{ jsonUrl: "x" }] })).toBe(true);
    expect(isCarstatSourcedReport({ make: "Kia" }, "carstat_vhr")).toBe(true);
    expect(isCarstatSourcedReport({ dataSource: "getcarapi", isStolen: true })).toBe(false);
  });

  it("clears true isStolen only", () => {
    expect(untriggerCarstatStolen({ isStolen: true }).data.isStolen).toBe(false);
    expect(untriggerCarstatStolen({ isStolen: true }).wasStolen).toBe(true);
    expect(untriggerCarstatStolen({ isStolen: true }).changed).toBe(true);
    expect(untriggerCarstatStolen({ isStolen: false }).changed).toBe(false);
    expect(untriggerCarstatStolen({ make: "BMW" }).changed).toBe(false);
  });

  it("serve guard only mutates Carstat", () => {
    expect(applyCarstatNotStolenForServe({ dataSource: "carstat_vhr", isStolen: true }).isStolen).toBe(
      false,
    );
    expect(
      applyCarstatNotStolenForServe({ dataSource: "getcarapi", isStolen: true }).isStolen,
    ).toBe(true);
  });

  it("drops contradictory no-accident extras and numeric part codes on serve", () => {
    const out = applyCarstatAccidentConsistencyForServe({
      dataSource: "carstat_vhr",
      accidents: [{ date: "2022-07-12", type: "insurance" }],
      vehicleExtras: [
        { key: "no_accident_history", label: "Accident history", value: "완전무사고" },
        { key: "kr_parts_repair", label: "Repair parts", value: "101700" },
        { key: "kr_parts_repair", label: "Repair parts", value: "Front Bumper" },
      ],
    });
    const extras = out.vehicleExtras as Array<{ value?: string }>;
    expect(extras).toHaveLength(1);
    expect(extras[0]?.value).toBe("Front Bumper");
  });
});
