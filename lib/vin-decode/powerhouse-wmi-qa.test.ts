/**
 * Powerhouse WMI expansion — NHTSA DecodeWMI / GetWMIsForManufacturer only.
 * Make must resolve. Year only when a unique ISO cycle remains inside a verified floor.
 * Never invent model. Never prefer-recent on ambiguous letters.
 */
import { describe, expect, it } from "vitest";
import { decodeVin, decodeVinLocalFree } from "./index";

function vin(wmi: string, yearCode: string, rest = "9BCDEXA123456"): string {
  const body = `${wmi}${rest}`;
  const chars = (body + "00000000000000000").slice(0, 17).split("");
  chars[9] = yearCode;
  return chars.join("");
}

type MakeRow = {
  wmi: string;
  make: string;
  country: string;
  /** Digit year unique under ISO / floor (null = must stay null). */
  digitYear: number | null;
  /** Letter year when floor leaves exactly one cycle (null = must stay null). */
  letterYear: number | null;
  letterCode?: string;
};

const ROWS: MakeRow[] = [
  // Non-NA WMIs: digit year omitted without a verified window (no guessing).
  // Lexus overrides of JT catch-all (NHTSA DecodeWMI)
  { wmi: "JT6", make: "Lexus", country: "Japan", digitYear: null, letterYear: null, letterCode: "A" },
  { wmi: "JT8", make: "Lexus", country: "Japan", digitYear: null, letterYear: null, letterCode: "A" },
  { wmi: "JT2", make: "Toyota", country: "Japan", digitYear: null, letterYear: null, letterCode: "A" },
  { wmi: "JT5", make: "Toyota", country: "Japan", digitYear: null, letterYear: null, letterCode: "A" },
  // GM DecodeWMI single-Make expansions — NA market may emit unique digit years
  { wmi: "3G1", make: "Chevrolet", country: "Mexico", digitYear: 2001, letterYear: null, letterCode: "A" },
  { wmi: "2G6", make: "Cadillac", country: "Canada", digitYear: 2001, letterYear: null, letterCode: "A" },
  { wmi: "2GC", make: "Chevrolet", country: "Canada", digitYear: 2001, letterYear: null, letterCode: "A" },
  { wmi: "2GT", make: "GMC", country: "Canada", digitYear: 2001, letterYear: null, letterCode: "A" },
  { wmi: "5GA", make: "Buick", country: "United States", digitYear: 2001, letterYear: null, letterCode: "A" },
  { wmi: "KL1", make: "Chevrolet", country: "South Korea", digitYear: null, letterYear: null, letterCode: "A" },
  { wmi: "LRE", make: "Cadillac", country: "China", digitYear: null, letterYear: null, letterCode: "N" },
  { wmi: "5G8", make: "Holden", country: "United States", digitYear: 2001, letterYear: null, letterCode: "A" },
  { wmi: "1G8", make: "Saturn", country: "United States", digitYear: 2001, letterYear: null, letterCode: "A" },
  { wmi: "5GR", make: "Hummer", country: "United States", digitYear: 2001, letterYear: null, letterCode: "A" },
  { wmi: "ADM", make: "Hummer", country: "South Africa", digitYear: null, letterYear: null, letterCode: "A" },
  // Niche / EV — verified floors unlock newer letter twin only
  { wmi: "50G", make: "Karma", country: "United States", digitYear: null, letterYear: 2022, letterCode: "N" },
  { wmi: "SLA", make: "Rolls-Royce", country: "United Kingdom", digitYear: null, letterYear: 2023, letterCode: "P" },
  { wmi: "VF9", make: "Bugatti", country: "France", digitYear: null, letterYear: 2016, letterCode: "G" },
  { wmi: "V39", make: "Bugatti", country: "Croatia", digitYear: null, letterYear: 2025, letterCode: "S" },
  { wmi: "YT9", make: "Koenigsegg", country: "Sweden", digitYear: null, letterYear: 2015, letterCode: "F" },
  { wmi: "5G2", make: "Cruise", country: "United States", digitYear: null, letterYear: 2024, letterCode: "R" },
  { wmi: "5G5", make: "BrightDrop", country: "United States", digitYear: null, letterYear: 2024, letterCode: "R" },
];

describe("powerhouse WMI — make / country / no invented model", () => {
  it("covers unique WMIs", () => {
    expect(new Set(ROWS.map((r) => r.wmi)).size).toBe(ROWS.length);
  });

  it.each(ROWS)("$wmi → $make / $country, model null", (row) => {
    const full = vin(row.wmi, "1");
    expect(full).toHaveLength(17);
    const r = decodeVin(full);
    expect(r.make, row.wmi).toBe(row.make);
    expect(r.country, row.wmi).toBe(row.country);
    expect(r.model, row.wmi).toBeNull();
    const free = decodeVinLocalFree(full);
    expect(free?.make, row.wmi).toBe(row.make);
    expect(free?.countryOfOrigin, row.wmi).toBe(row.country);
  });
});

describe("powerhouse WMI — year only when unique", () => {
  it.each(ROWS)("$wmi digit / letter year contract", (row) => {
    const digit = decodeVin(vin(row.wmi, "1"));
    expect(digit.year, `${row.wmi} digit`).toBe(row.digitYear);

    const letter = decodeVin(vin(row.wmi, row.letterCode ?? "A"));
    expect(letter.year, `${row.wmi} letter`).toBe(row.letterYear);
    // Never invent the older ISO twin from a letter while +30 is live.
    if (row.letterYear != null) {
      expect(letter.year).toBeGreaterThanOrEqual(2010);
    }
  });

  it("Freightliner 1FU make-only, year forced null (heavy truck layout)", () => {
    const r = decodeVin(vin("1FU", "1"));
    expect(r.make).toBe("Freightliner");
    expect(r.year).toBeNull();
    expect(decodeVin(vin("1FU", "A")).year).toBeNull();
  });

  it("JT6 Lexus never falls back to Toyota via JT catch-all", () => {
    expect(decodeVin(vin("JT6", "N")).make).toBe("Lexus");
    expect(decodeVin(vin("JTH", "N")).make).toBe("Lexus");
    expect(decodeVin(vin("JT2", "N")).make).toBe("Toyota");
  });

  it("ambiguous letter without floor stays null (classic Chevy 1G1)", () => {
    expect(decodeVin(vin("1G1", "A")).year).toBeNull();
    expect(decodeVin(vin("1G1", "1")).year).toBe(2001);
  });
});
