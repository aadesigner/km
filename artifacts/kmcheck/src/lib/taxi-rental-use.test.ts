import { describe, expect, it } from "vitest";
import { hasTaxiOrRentalUse } from "./taxi-rental-use";

describe("hasTaxiOrRentalUse", () => {
  it("flags explicit isTaxi", () => {
    expect(hasTaxiOrRentalUse(true, [])).toBe(true);
  });

  it("flags Korean rental extras when isTaxi is unset", () => {
    expect(
      hasTaxiOrRentalUse(null, [
        { key: "has_rent_use_record", label: "Rental use record", value: "Yes" },
      ]),
    ).toBe(true);
  });

  it("flags rental_use_history present", () => {
    expect(
      hasTaxiOrRentalUse(false, [
        { key: "rental_use_history", label: "Rental", value: "Yes" },
      ]),
    ).toBe(true);
  });

  it("stays clear when rental is absent", () => {
    expect(
      hasTaxiOrRentalUse(false, [
        { key: "has_rent_use_record", label: "Rental use record", value: "No" },
      ]),
    ).toBe(false);
  });
});
