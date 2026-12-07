/**
 * Google Ads purchase conversion (kmcheck.com).
 * Tag AW-16905205316 is configured sitewide by SiteAnalytics.
 * Fire only after server-confirmed PayPal/POK payment — never free/failed/dashboard.
 */

export const GOOGLE_ADS_ID = "AW-16905205316";
export const GOOGLE_ADS_PURCHASE_LABEL = "b0oCCNyMt8cdEMTsg_0-";
export const GOOGLE_ADS_PURCHASE_SEND_TO = `${GOOGLE_ADS_ID}/${GOOGLE_ADS_PURCHASE_LABEL}`;

const ADS_LOADER_ATTR = "data-kmcheck-ads-loader";
const ADS_CONFIG_ATTR = "data-kmcheck-ads-config";

/** One gtag('config', AW-…) per page lifetime (reset on public-analytics teardown). */
let adsConfigApplied = false;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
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

/** Ensure dataLayer + gtag stub exist so conversion never throws "gtag is not defined". */
export function ensureGtag(): void {
  if (typeof window === "undefined") return;
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== "function") {
    window.gtag = function gtag(...args: unknown[]) {
      window.dataLayer!.push(args);
    };
  }
}

/**
 * Load gtag.js for the Ads ID (Conversion Linker) and call gtag('config', AW-…).
 * Safe to call on every public page; config runs exactly once until teardown.
 */
export function injectGoogleAdsTag(): void {
  if (typeof document === "undefined") return;
  ensureGtag();

  if (!document.querySelector(`script[${ADS_LOADER_ATTR}]`)) {
    // Prefer a dedicated Ads loader so AW works even when GA/GTM are off.
    const existingGtag = document.querySelector(
      'script[src*="googletagmanager.com/gtag/js"]',
    );
    if (!existingGtag) {
      const loader = document.createElement("script");
      loader.async = true;
      loader.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GOOGLE_ADS_ID)}`;
      loader.setAttribute(ADS_LOADER_ATTR, GOOGLE_ADS_ID);
      document.head.appendChild(loader);
    } else {
      existingGtag.setAttribute(ADS_LOADER_ATTR, GOOGLE_ADS_ID);
    }
  }

  if (adsConfigApplied) return;

  if (!document.querySelector(`script[${ADS_CONFIG_ATTR}]`)) {
    const config = document.createElement("script");
    config.setAttribute(ADS_CONFIG_ATTR, GOOGLE_ADS_ID);
    config.innerHTML =
      `window.dataLayer=window.dataLayer||[];` +
      `function gtag(){dataLayer.push(arguments);}` +
      `gtag('js',new Date());` +
      `gtag('config','${GOOGLE_ADS_ID}');`;
    document.head.appendChild(config);
  } else if (typeof window.gtag === "function") {
    window.gtag("config", GOOGLE_ADS_ID);
  }
  adsConfigApplied = true;
}

/** Sync reset so public re-entry can config AW again after dashboard teardown. */
export function resetGoogleAdsConfigApplied(): void {
  adsConfigApplied = false;
}

export function removeInjectedGoogleAds(): void {
  try {
    document
      .querySelectorAll(`script[${ADS_LOADER_ATTR}],script[${ADS_CONFIG_ATTR}]`)
      .forEach((el) => el.remove());
  } catch {
    /* ignore */
  }
  resetGoogleAdsConfigApplied();
}

/**
 * Purchase conversion — once per paid order.
 * Skips value ≤ 0 (free/test), missing ids, and repeat fires (sessionStorage).
 */
export function trackGoogleAdsPurchase(opts: {
  transactionId: string;
  value: number;
  currency: string;
}): boolean {
  const transactionId = opts.transactionId.trim();
  const currency = opts.currency.trim().toUpperCase();
  const value = Number(opts.value);

  if (!transactionId || !currency) return false;
  if (!Number.isFinite(value) || value <= 0) return false;

  const guardKey = `gads_purchase_${transactionId}`;
  if (sessionGet(guardKey) === "1") return false;

  ensureGtag();

  try {
    window.gtag!("event", "conversion", {
      send_to: GOOGLE_ADS_PURCHASE_SEND_TO,
      value,
      currency,
      transaction_id: transactionId,
    });

    // GTM path: Conversion Tracking tag can listen for this dataLayer event.
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({
      event: "purchase",
      value,
      currency,
      transaction_id: transactionId,
    });

    sessionSet(guardKey, "1");
    return true;
  } catch {
    return false;
  }
}
