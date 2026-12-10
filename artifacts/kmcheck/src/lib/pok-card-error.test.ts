import { describe, expect, it } from "vitest";
import { decidePokCardError, isPokWalletSetupError, pokCardErrorI18nKey } from "./pok-card-error";

describe("pokCardErrorI18nKey", () => {
  it("maps validation / form to check-details copy", () => {
    expect(pokCardErrorI18nKey({ type: "VALIDATION_ERROR", message: "secret stack" }))
      .toBe("checkout_error_card_validation");
    expect(pokCardErrorI18nKey({ type: "FORM_ERROR", message: "http://pok.internal/x" }))
      .toBe("checkout_error_card_validation");
  });

  it("maps general / unknown to safe failed copy (never uses raw message)", () => {
    expect(pokCardErrorI18nKey({ type: "GENERAL_ERROR", message: "Failed to process card, wrong" }))
      .toBe("checkout_error_card_failed");
    expect(pokCardErrorI18nKey({ message: "anything technical" }))
      .toBe("checkout_error_card_failed");
    expect(pokCardErrorI18nKey(undefined)).toBe("checkout_error_card_failed");
  });
});

describe("decidePokCardError", () => {
  it("ignores Apple/Google/Samsung Pay setup GENERAL_ERROR so card fields stay usable", () => {
    expect(isPokWalletSetupError({ type: "GENERAL_ERROR", message: "Apple Pay is not available" })).toBe(true);
    expect(decidePokCardError({ type: "GENERAL_ERROR", message: "Google Pay setup failed" }))
      .toEqual({ i18nKey: null, remount: false });
    expect(decidePokCardError({ type: "GENERAL_ERROR", message: "Samsung Pay unavailable" }))
      .toEqual({ i18nKey: null, remount: false });
  });

  it("keeps form mounted for validation errors", () => {
    expect(decidePokCardError({ type: "FORM_ERROR", message: "declined" }))
      .toEqual({ i18nKey: "checkout_error_card_validation", remount: false });
  });

  it("remounts after real GENERAL_ERROR (POK replaces form with dead panel)", () => {
    expect(decidePokCardError({ type: "GENERAL_ERROR", message: "3-D Secure failed" }))
      .toEqual({ i18nKey: "checkout_error_card_failed", remount: true });
  });
});
