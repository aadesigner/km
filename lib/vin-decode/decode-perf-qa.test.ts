/**
 * Throughput smoke — local decode must stay fast under bulk load.
 * Not a micro-benchmark of absolute ms (CI variance); catches regressions.
 */
import { describe, expect, it } from "vitest";
import { decodeVin, decodeVinLocalFree, matchLongestPrefix, compilePrefixRules } from "./index";

const SAMPLE_VINS = [
  "VF12R011A60099555", // Renault — year null
  "WDDZF4JB0LA123456", // Mercedes letter VDS
  "WBA21EM00P9R09775", // BMW X7
  "WVWZZZ3CZWE123456", // VW Passat
  "1G1XXXXXX11234567", // Chevy NA digit year
  "YS3FD49Y241012345", // Saab
  "KMHL341BGM1234567", // Hyundai IONIQ 5
  "JT2XXXXXX11234567", // Toyota JP — year null
  "5YJ3E1EA1KF123456", // Tesla
  "SALCA2BG0HH123456", // Land Rover (padded-ish)
  "WAUZZZ8V9KA123456", // Audi
  "WP0ZZZ99ZTS123456", // Porsche-ish
  "UU1DJF00061234567", // Dacia
  "7FCT11A11PA123456", // Rivian
  "ZFAXXXXXX61234567", // Fiat
];

describe("decodeVin performance / power", () => {
  it("decodes a mixed brand batch correctly (no throws)", () => {
    for (const vin of SAMPLE_VINS) {
      const r = decodeVin(vin);
      expect(r.vin).toHaveLength(17);
      expect(r.wmi).toHaveLength(3);
    }
  });

  it("handles 5k mixed decodes under a soft budget", () => {
    const start = performance.now();
    let n = 0;
    for (let i = 0; i < 5000; i++) {
      decodeVin(SAMPLE_VINS[i % SAMPLE_VINS.length]!);
      n++;
    }
    const ms = performance.now() - start;
    // Soft ceiling: ~0.4ms/VIN average on CI; keeps us honest without flaking.
    expect(n).toBe(5000);
    expect(ms).toBeLessThan(4000);
  });

  it("prefix trie returns longest match", () => {
    const rules = compilePrefixRules([
      { prefix: "WDD", model: "short" },
      { prefix: "WDD213", model: "long" },
      { prefix: "WDD2", model: "mid" },
    ]);
    expect(matchLongestPrefix("WDD213042GA123456", rules)?.model).toBe("long");
    expect(matchLongestPrefix("WDD999042GA123456", rules)?.model).toBe("short");
    expect(matchLongestPrefix("XXX213042GA123456", rules)).toBeNull();
  });

  it("local-free path stays consistent with decodeVin year contract", () => {
    const free = decodeVinLocalFree("VF12R011A60099555");
    expect(free?.make).toBe("Renault");
    expect(free?.year).toBeNull();
  });
});
