import type { PokSdkOrder } from "./pokClient.js";

/** True when POK already took money / finished — never create a second charge. */
export function isPokSdkOrderAlreadySettled(order: PokSdkOrder): boolean {
  if (!order?.id) return false;
  if (order.isCompleted) return true;
  const status = String(order.status ?? "").trim().toLowerCase();
  return status === "paid" || status === "awaiting_capture";
}

function pokStatus(order: PokSdkOrder): string {
  return String(order.status ?? "").trim().toLowerCase();
}

/** Terminal unpaid / closed — local row can be abandoned; do not remount GuestCheckout. */
export function isPokSdkOrderTerminalUnpaid(order: PokSdkOrder): boolean {
  if (!order?.id) return true;
  if (order.isCanceled) return true;
  if (order.isRefunded) return true;
  const status = pokStatus(order);
  return (
    status === "expired"
    || status === "canceled"
    || status === "cancelled"
    || status === "refunded"
    || status === "partially_refunded"
  );
}

/**
 * Whether GuestCheckoutForm can safely remount this order.
 * POK docs: do NOT treat `hasFailedPaymentFlow` as terminal — it is true mid-attempt
 * and for reserved autoCapture:false. Rely on `status` only for remount eligibility.
 */
export function isPokSdkOrderReusableForGuestCheckout(order: PokSdkOrder): boolean {
  if (!order?.id) return false;
  if (isPokSdkOrderAlreadySettled(order)) return false;
  if (isPokSdkOrderTerminalUnpaid(order)) return false;

  const status = pokStatus(order);
  // Prefer explicit created; missing status is OK for brand-new orders.
  if (status && status !== "created") return false;
  return true;
}

/**
 * Prior attempt not successful but order still `created`.
 * Safe recreate only AFTER a successful POK cancel — never mint a second charge while this is open.
 */
export function isPokSdkOrderFailedAttemptStillOpen(order: PokSdkOrder): boolean {
  return isPokSdkOrderReusableForGuestCheckout(order) && order.hasFailedPaymentFlow === true;
}

/** Prefer explicit can.cancel; fall back to lifecycle when `can` is absent. */
export function pokSdkOrderLikelyCancelable(order: PokSdkOrder): boolean {
  if (order.can?.cancel === false) return false;
  if (order.can?.cancel === true) return true;
  if (isPokSdkOrderAlreadySettled(order) && pokStatus(order) === "paid") return false;
  if (order.isRefunded) return false;
  const status = pokStatus(order);
  return status === "created" || status === "expired" || status === "awaiting_capture" || !status;
}
