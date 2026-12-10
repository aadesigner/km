import type { PaymentErrorResponse } from "@nebula-ltd/pok-payments-js";

export type PokCardErrorDecision = {
  /** i18n key to show; null = do not surface a blocking banner (wallet setup noise). */
  i18nKey: string | null;
  /**
   * When true, clear the mounted POK order so the customer can create a fresh form.
   * POK GENERAL_ERROR replaces the form with a dead error panel — remount is required.
   */
  remount: boolean;
};

/** Apple/Google/Samsung Pay setup failures must not kill card checkout (POK docs). */
export function isPokWalletSetupError(error: PaymentErrorResponse | null | undefined): boolean {
  if (!error || error.type !== "GENERAL_ERROR") return false;
  const msg = String(error.message ?? "").toLowerCase();
  return /apple\s*pay|google\s*pay|samsung\s*pay|wallet|digital\s*wallet|payment\s*request|unified\s*checkout/.test(msg);
}

/**
 * Map POK SDK card errors → our i18n keys + remount policy.
 * Never forward raw SDK messages (may contain internal / partner details).
 */
export function decidePokCardError(
  error: PaymentErrorResponse | null | undefined,
): PokCardErrorDecision {
  if (isPokWalletSetupError(error)) {
    return { i18nKey: null, remount: false };
  }
  switch (error?.type) {
    case "VALIDATION_ERROR":
    case "FORM_ERROR":
      return { i18nKey: "checkout_error_card_validation", remount: false };
    case "GENERAL_ERROR":
    default:
      return { i18nKey: "checkout_error_card_failed", remount: true };
  }
}

/** @deprecated prefer decidePokCardError — kept for older call sites/tests. */
export function pokCardErrorI18nKey(error: PaymentErrorResponse | null | undefined): string {
  return decidePokCardError(error).i18nKey ?? "checkout_error_card_failed";
}
