/**
 * Lightweight Google Ads click-id helpers.
 * - Capture: only when the URL actually has gclid/gbraid/… (ad landing).
 * - Restore: only on checkout paths (needed before PayPal leave).
 * No global history patches, no sync boot script, no work on admin/dashboard.
 */

export const ADS_CLICK_ID_KEYS = [
  "gclid",
  "gbraid",
  "wbraid",
  "gad_source",
  "gad_campaignid",
] as const;

export const ADS_CLICK_IDS_STORAGE_KEY = "kmcheck_ads_click_ids_v1";

/** Cheap scan — avoid URL parsing when the query has no Ads click ids. */
const ADS_CLICK_IN_SEARCH_RE = /[?&](gclid|gbraid|wbraid|gad_source|gad_campaignid)=/i;

/** Checkout only — where conversion attribution must still see click ids. */
const CHECKOUT_PATH_RE = /^\/[a-z]{2}\/(checkout|credits\/checkout)(?:\/|$)/;

type ClickIdMap = Partial<Record<(typeof ADS_CLICK_ID_KEYS)[number], string>>;

function normalizePathname(pathname: string): string {
  const raw = (pathname.split("?")[0] ?? pathname).split("#")[0] ?? pathname;
  return raw.replace(/\/$/, "") || "/";
}

export function isCheckoutAdsClickPath(pathname: string): boolean {
  return CHECKOUT_PATH_RE.test(normalizePathname(pathname));
}

function readStore(): ClickIdMap {
  try {
    const raw = sessionStorage.getItem(ADS_CLICK_IDS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: ClickIdMap = {};
    for (const key of ADS_CLICK_ID_KEYS) {
      const v = parsed[key];
      if (typeof v === "string" && v.trim()) out[key] = v.trim().slice(0, 200);
    }
    return out;
  } catch {
    return {};
  }
}

function writeStore(map: ClickIdMap): void {
  try {
    if (Object.keys(map).length === 0) return;
    sessionStorage.setItem(ADS_CLICK_IDS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* private mode */
  }
}

/** Snapshot click IDs from a URL that already contains them. */
export function captureAdsClickIdsFromUrl(
  href: string = typeof window !== "undefined" ? window.location.href : "",
): ClickIdMap {
  if (!href || !ADS_CLICK_IN_SEARCH_RE.test(href)) return readStore();
  try {
    const sp = new URL(href).searchParams;
    const next: ClickIdMap = { ...readStore() };
    let changed = false;
    for (const key of ADS_CLICK_ID_KEYS) {
      const v = sp.get(key)?.trim();
      if (v && next[key] !== v.slice(0, 200)) {
        next[key] = v.slice(0, 200);
        changed = true;
      }
    }
    if (changed) writeStore(next);
    return next;
  } catch {
    return readStore();
  }
}

/**
 * Put stored click ids back on the URL (checkout only).
 * Never touches payment params (token, PayerID).
 */
export function restoreAdsClickIdsToUrl(): boolean {
  if (typeof window === "undefined") return false;
  const stored = readStore();
  if (Object.keys(stored).length === 0) return false;

  try {
    const url = new URL(window.location.href);
    let changed = false;
    for (const key of ADS_CLICK_ID_KEYS) {
      const v = stored[key];
      if (!v || url.searchParams.has(key)) continue;
      url.searchParams.set(key, v);
      changed = true;
    }
    if (!changed) return false;
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
    return true;
  } catch {
    return false;
  }
}

/** Public marketing: save click ids only when present in the URL (no-op otherwise). */
export function maybeCaptureAdsClickIdsFromLocation(): void {
  if (typeof window === "undefined") return;
  if (!ADS_CLICK_IN_SEARCH_RE.test(window.location.search)) return;
  captureAdsClickIdsFromUrl(window.location.href);
}

/** Checkout only: restore stored click ids before pay leave. */
export function maybeRestoreAdsClickIdsOnCheckout(pathname: string): void {
  if (!isCheckoutAdsClickPath(pathname)) return;
  restoreAdsClickIdsToUrl();
}
