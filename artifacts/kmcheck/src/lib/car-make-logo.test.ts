import { afterEach, describe, expect, it } from "vitest";
import {
  markCarMakeLogoFailed,
  resetCarMakeLogoSessionStateForTests,
  resolveCarMakeLogoSlug,
  resolveCarMakeLogoUrl,
  slugifyCarMake,
} from "./car-make-logo";
import { CAR_MAKE_LOGO_SLUGS } from "./car-make-logo-slugs";

afterEach(() => {
  resetCarMakeLogoSessionStateForTests();
});

describe("slugifyCarMake", () => {
  it("strips accents and hyphenates", () => {
    expect(slugifyCarMake("Škoda")).toBe("skoda");
    expect(slugifyCarMake("Citroën")).toBe("citroen");
    expect(slugifyCarMake("Mercedes-Benz")).toBe("mercedes-benz");
    expect(slugifyCarMake("Land Rover")).toBe("land-rover");
  });
});

describe("resolveCarMakeLogoSlug", () => {
  it("maps aliases and common makes to allowlisted slugs", () => {
    expect(resolveCarMakeLogoSlug("VW")).toBe("volkswagen");
    expect(resolveCarMakeLogoSlug("Mercedes")).toBe("mercedes-benz");
    expect(resolveCarMakeLogoSlug("BMW")).toBe("bmw");
    expect(resolveCarMakeLogoSlug("Range Rover")).toBe("land-rover");
    expect(resolveCarMakeLogoSlug("Škoda")).toBe("skoda");
    expect(resolveCarMakeLogoSlug("Toyota")).toBe("toyota");
    for (const slug of [
      "volkswagen",
      "mercedes-benz",
      "bmw",
      "land-rover",
      "skoda",
      "toyota",
    ]) {
      expect(CAR_MAKE_LOGO_SLUGS.has(slug)).toBe(true);
    }
  });

  it("returns null for empty or unknown makes (no speculative CDN hit)", () => {
    expect(resolveCarMakeLogoSlug(null)).toBeNull();
    expect(resolveCarMakeLogoSlug("   ")).toBeNull();
    expect(resolveCarMakeLogoSlug("NotARealCarBrandXYZ")).toBeNull();
    expect(resolveCarMakeLogoUrl("NotARealCarBrandXYZ")).toBeNull();
  });
});

describe("resolveCarMakeLogoUrl", () => {
  it("builds pinned thumb CDN url", () => {
    expect(resolveCarMakeLogoUrl("Toyota")).toBe(
      "https://cdn.jsdelivr.net/gh/filippofilip95/car-logos-dataset@e3abce1356030bda9f4a611f632d96127ae1a93a/logos/thumb/toyota.png",
    );
  });

  it("stops resolving a make after a session failure", () => {
    const url = resolveCarMakeLogoUrl("Audi");
    expect(url).toBeTruthy();
    markCarMakeLogoFailed(url!);
    expect(resolveCarMakeLogoUrl("Audi")).toBeNull();
    expect(resolveCarMakeLogoUrl("audi")).toBeNull();
  });
});
