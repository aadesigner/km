import { describe, expect, it } from "vitest";
import {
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
});
