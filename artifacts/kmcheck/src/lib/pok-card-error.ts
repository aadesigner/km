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

/** POK 2.1.x default copy used for both wallet init failures and some charge failures. */
const POK_GENERIC_SDK_MSG_RE =
  /^(something went wrong!?|qualcosa è andato storto!?|diçka shkoi keq!?|an unexpected error occurred!?)$/i;

const POK_WALLET_HINT_RE =
  /apple\s*pay|google\s*pay|samsung\s*pay|wallet|digital\s*wallet|payment\s*request|unified\s*checkout|express checkout|capture context|client library|targetOrigins?|http:\/\/.*origin/i;

export function isPokGenericSdkErrorMessage(message: string | null | undefined): boolean {
  return POK_GENERIC_SDK_MSG_RE.test(String(message ?? "").trim());
}

/** Explicit wallet/setup failures must not kill card checkout (POK docs). */
export function isPokWalletSetupError(error: PaymentErrorResponse | null | undefined): boolean {
  if (!error || error.type !== "GENERAL_ERROR") return false;
  return POK_WALLET_HINT_RE.test(String(error.message ?? ""));
}

/** True when GuestCheckout still shows card fields (wallet noise) vs the fatal error panel. */
export function isPokCardFormStillUsable(host: HTMLElement | null | undefined): boolean {
  if (!host) return false;
  if (host.querySelector(".pok-payment-info-container")) return false;
  return !!host.querySelector(".pok-payment-form, input.pok-payment-input");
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

/**
 * Resolve with DOM when the SDK message is ambiguous.
 * POK 2.1.x WalletPayment calls the shared onError with "Something went wrong!" while
 * card fields stay mounted; real charge failures swap in .pok-payment-info-container.
 */
export function resolvePokCardError(
  error: PaymentErrorResponse | null | undefined,
  host?: HTMLElement | null,
): PokCardErrorDecision {
  if (isPokWalletSetupError(error)) {
    return { i18nKey: null, remount: false };
  }

  if (error?.type === "GENERAL_ERROR" && isPokGenericSdkErrorMessage(error.message)) {
    if (host && !isPokCardFormStillUsable(host)) {
      return { i18nKey: "checkout_error_card_failed", remount: true };
    }
    // Card form still present (or host unknown mid-tick) → treat as wallet/setup noise.
    return { i18nKey: null, remount: false };
  }

  return decidePokCardError(error);
}

/** @deprecated prefer decidePokCardError — kept for older call sites/tests. */
export function pokCardErrorI18nKey(error: PaymentErrorResponse | null | undefined): string {
  return decidePokCardError(error).i18nKey ?? "checkout_error_card_failed";
}
