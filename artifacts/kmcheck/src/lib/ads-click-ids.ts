/**
 * Persist Google Ads click IDs across SPA navigations / accidental query strips.
 * Critical when Consent Mode keeps ad_storage denied (Reject) — gclid must stay
 * available until PayPal leave so Google can still attribute the session.
 */

export const ADS_CLICK_ID_KEYS = [
  "gclid",
  "gbraid",
  "wbraid",
  "gad_source",
  "gad_campaignid",
] as const;

export const ADS_CLICK_IDS_STORAGE_KEY = "kmcheck_ads_click_ids_v1";

type ClickIdMap = Partial<Record<(typeof ADS_CLICK_ID_KEYS)[number], string>>;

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

/** Snapshot click IDs from the current URL into sessionStorage. */
export function captureAdsClickIdsFromUrl(
  href: string = typeof window !== "undefined" ? window.location.href : "",
): ClickIdMap {
  if (!href) return readStore();
  try {
    const sp = new URL(href).searchParams;
    const prev = readStore();
    const next: ClickIdMap = { ...prev };
    for (const key of ADS_CLICK_ID_KEYS) {
      const v = sp.get(key)?.trim();
      if (v) next[key] = v.slice(0, 200);
    }
    writeStore(next);
    return next;
  } catch {
    return readStore();
  }
}

/**
 * If a redirect/SPA step dropped gclid (etc.) but we still have them in session,
 * put them back on the URL without removing other params.
 * Never touches payment/auth params (token, PayerID, etc.).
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
      if (!v) continue;
      if (!url.searchParams.has(key)) {
        url.searchParams.set(key, v);
        changed = true;
      }
    }
    if (!changed) return false;
    // replaceState only — do not use assign/reload (would interrupt PayPal/POK return).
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

/** Capture then restore — call on public marketing routes. */
export function ensureAdsClickIdsOnUrl(): void {
  captureAdsClickIdsFromUrl();
  restoreAdsClickIdsToUrl();
}
