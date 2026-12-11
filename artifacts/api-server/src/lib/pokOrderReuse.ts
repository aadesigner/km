import type { PokSdkOrder } from "./pokClient.js";

/** True when POK already took money / finished — never create a second charge. */
export function isPokSdkOrderAlreadySettled(order: PokSdkOrder): boolean {
  if (!order?.id) return false;
  if (order.isCompleted) return true;
  const status = String(order.status ?? "").trim().toLowerCase();
  return status === "paid" || status === "awaiting_capture";
}

/**
 * Whether GuestCheckoutForm can safely remount this order.
 * After a declined card / GENERAL_ERROR, reusing the same order often paints
 * POK's dead "failed" panel immediately — create a fresh order instead.
 */
export function isPokSdkOrderReusableForGuestCheckout(order: PokSdkOrder): boolean {
  if (!order?.id) return false;
  if (isPokSdkOrderAlreadySettled(order)) return false;
  if (order.isCanceled) return false;
  if (order.isRefunded) return false;
  if (order.hasFailedPaymentFlow === true) return false;

  const status = String(order.status ?? "").trim().toLowerCase();
  if (
    status === "expired"
    || status === "canceled"
    || status === "cancelled"
    || status === "refunded"
    || status === "partially_refunded"
  ) {
    return false;
  }
  // Prefer explicit created; missing status is OK for brand-new orders.
  if (status && status !== "created") return false;
  return true;
}
