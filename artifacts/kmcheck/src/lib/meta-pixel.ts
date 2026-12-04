/**
 * Safe Meta Pixel conversion helpers.
 * No-ops when fbq is missing (pixel disabled / not yet loaded / ad-blocked).
 * Base pixel snippet is loaded by SiteAnalytics from admin settings — do not re-init here.
 */

type FbqFn = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue?: unknown[];
};

declare global {
  interface Window {
    fbq?: FbqFn;
  }
}

export type MetaBrowserPaymentMethod = "paypal" | "pok";

function safeFbq(...args: unknown[]): boolean {
  if (typeof window === "undefined") return false;
  if (typeof window.fbq !== "function") return false;
  try {
    window.fbq(...args);
    return true;
  } catch {
    return false;
  }
}

function sessionGet(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function sessionSet(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
}

/** ViewContent — VIN search returned a payable/reportable result. */
export function trackMetaViewContent(vin: string): void {
  const id = vin.trim().toUpperCase();
  if (!id) return;
  const guardKey = `px_viewcontent_${id}`;
  if (sessionGet(guardKey) === "1") return;
  if (!safeFbq("track", "ViewContent", {
    content_name: "VIN report",
    content_ids: [id],
    content_type: "product",
  })) return;
  sessionSet(guardKey, "1");
}

/** InitiateCheckout — PayPal or POK pay started. */
export function trackMetaInitiateCheckout(opts: {
  value: number;
  currency: string;
  vin: string;
  orderOrSessionId: string;
  paymentMethod: MetaBrowserPaymentMethod;
}): void {
  const vin = opts.vin.trim().toUpperCase();
  const currency = opts.currency.trim().toUpperCase();
  const eventId = `ic_${opts.orderOrSessionId}`;
  if (!vin || !currency || !Number.isFinite(opts.value)) return;
  safeFbq(
    "track",
    "InitiateCheckout",
    {
      value: opts.value,
      currency,
      content_ids: [vin],
      num_items: 1,
      payment_method: opts.paymentMethod,
    },
    { eventID: eventId },
  );
}

/**
 * Purchase — only after PayPal or POK payment is confirmed.
 * Deduped once per order via sessionStorage `px_purchase_${orderId}`.
 */
export function trackMetaPurchase(opts: {
  orderId: string;
  value: number;
  currency: string;
  vin: string;
  paymentMethod?: MetaBrowserPaymentMethod;
}): void {
  const orderId = opts.orderId.trim();
  const vin = opts.vin.trim().toUpperCase();
  const currency = opts.currency.trim().toUpperCase();
  if (!orderId || !vin || !currency || !Number.isFinite(opts.value)) return;

  const guardKey = `px_purchase_${orderId}`;
  if (sessionGet(guardKey) === "1") return;

  const custom: Record<string, unknown> = {
    value: opts.value,
    currency,
    content_ids: [vin],
    content_type: "product",
  };
  if (opts.paymentMethod) custom.payment_method = opts.paymentMethod;

  const ok = safeFbq(
    "track",
    "Purchase",
    custom,
    { eventID: `purchase_${orderId}` },
  );
  if (ok) sessionSet(guardKey, "1");
}
