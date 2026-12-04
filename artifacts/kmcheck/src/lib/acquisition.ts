/**
 * First-touch marketing acquisition (client).
 * Server also stamps km_acq on the first HTML request (Referer + URL).
 */

import {
  classifyAcquisition as classifyAcquisitionCore,
  isStrongerAcquisition,
  pickStrongerAcquisition,
  type AcquisitionBucket,
  type AcquisitionPayload,
} from "../../../api-server/src/lib/acquisitionClassify";

export type { AcquisitionBucket, AcquisitionPayload };
export { isStrongerAcquisition, pickStrongerAcquisition };

const STORAGE_KEY = "kmcheck_acquisition_v1";
const COOKIE_NAME = "km_acq";
const UTM_COOKIE_NAME = "km_utm";
const TTL_MS = 90 * 24 * 60 * 60 * 1000;
const COOKIE_MAX_AGE_SEC = 90 * 24 * 60 * 60;
/** Dedicated UTM cookie for ad attribution on orders — 30 days. */
const UTM_COOKIE_MAX_AGE_SEC = 30 * 24 * 60 * 60;

export type CheckoutUtmAttribution = {
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  utmTerm: string | null;
};

export type CheckoutMetaAttribution = {
  fbp: string | null;
  fbc: string | null;
  eventSourceUrl: string | null;
} & CheckoutUtmAttribution;

type Stored = { payload: AcquisitionPayload; expiresAt: number };

export function classifyAcquisition(
  href: string = typeof window !== "undefined" ? window.location.href : "",
  referrerUrl: string = typeof document !== "undefined" ? document.referrer : "",
  userAgent: string = typeof navigator !== "undefined" ? navigator.userAgent : "",
): AcquisitionPayload {
  const selfHost = typeof window !== "undefined" ? window.location.hostname : null;
  return classifyAcquisitionCore(href, referrerUrl, userAgent, selfHost);
}

function readStored(): Stored | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Stored;
    if (!parsed?.payload?.bucket || !parsed.expiresAt) return null;
    if (Date.now() > parsed.expiresAt) {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeStored(payload: AcquisitionPayload): void {
  try {
    const stored: Stored = { payload, expiresAt: Date.now() + TTL_MS };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // private mode / quota — ignore
  }
}

function toBase64Url(json: string): string {
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(raw: string): string {
  const b64 = raw.replace(/-/g, "+").replace(/_/g, "/");
  const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
  const bin = atob(b64 + pad);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function readCookiePayload(): AcquisitionPayload | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(/(?:^|; )km_acq=([^;]*)/);
  if (!match?.[1]) return null;
  try {
    const json = decodeURIComponent(match[1]).startsWith("{")
      ? decodeURIComponent(match[1])
      : fromBase64Url(decodeURIComponent(match[1]));
    const parsed = JSON.parse(json) as AcquisitionPayload;
    return parsed?.bucket ? parsed : null;
  } catch {
    return null;
  }
}

function cookieSecureSuffix(): string {
  return typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
}

function readRawCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = document.cookie.match(new RegExp(`(?:^|; )${escaped}=([^;]*)`));
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/** Persist landing UTMs in a dedicated first-party cookie (30 days) for order attribution. */
export function syncUtmCookie(payload?: AcquisitionPayload | null): void {
  if (typeof document === "undefined") return;
  const p = payload ?? getStoredAcquisition();
  if (!p) return;
  const utm = {
    utm_source: p.source ?? null,
    utm_medium: p.medium ?? null,
    utm_campaign: p.campaign ?? null,
    utm_content: p.content ?? null,
    utm_term: p.term ?? null,
  };
  if (!utm.utm_source && !utm.utm_medium && !utm.utm_campaign && !utm.utm_content && !utm.utm_term) {
    return;
  }
  try {
    const val = toBase64Url(JSON.stringify(utm));
    document.cookie = `${UTM_COOKIE_NAME}=${val}; Path=/; Max-Age=${UTM_COOKIE_MAX_AGE_SEC}; SameSite=Lax${cookieSecureSuffix()}`;
  } catch {
    // ignore
  }
}

function readUtmCookie(): CheckoutUtmAttribution | null {
  const raw = readRawCookie(UTM_COOKIE_NAME);
  if (!raw) return null;
  try {
    const json = raw.startsWith("{") ? raw : fromBase64Url(raw);
    const parsed = JSON.parse(json) as Record<string, unknown>;
    return {
      utmSource: typeof parsed.utm_source === "string" ? parsed.utm_source : null,
      utmMedium: typeof parsed.utm_medium === "string" ? parsed.utm_medium : null,
      utmCampaign: typeof parsed.utm_campaign === "string" ? parsed.utm_campaign : null,
      utmContent: typeof parsed.utm_content === "string" ? parsed.utm_content : null,
      utmTerm: typeof parsed.utm_term === "string" ? parsed.utm_term : null,
    };
  } catch {
    return null;
  }
}

/**
 * If URL has fbclid and no `_fbc` cookie yet, set Meta's click id cookie:
 * `_fbc = fb.1.<timestamp>.<fbclid>` (90 days).
 */
export function ensureMetaFbcCookie(href: string = typeof window !== "undefined" ? window.location.href : ""): string | null {
  if (typeof document === "undefined") return readRawCookie("_fbc");
  const existing = readRawCookie("_fbc");
  if (existing) return existing;
  let fbclid: string | null = null;
  try {
    fbclid = new URL(href).searchParams.get("fbclid")?.trim() || null;
  } catch {
    fbclid = null;
  }
  if (!fbclid) {
    const acq = getStoredAcquisition();
    if (acq?.clickIdType === "fbclid" && acq.clickId) fbclid = acq.clickId;
  }
  if (!fbclid) return null;
  const fbc = `fb.1.${Date.now()}.${fbclid.slice(0, 200)}`;
  try {
    document.cookie = `_fbc=${encodeURIComponent(fbc)}; Path=/; Max-Age=${COOKIE_MAX_AGE_SEC}; SameSite=Lax${cookieSecureSuffix()}`;
  } catch {
    return null;
  }
  return fbc;
}

export function getMetaBrowserIds(): { fbp: string | null; fbc: string | null } {
  return {
    fbp: readRawCookie("_fbp"),
    fbc: ensureMetaFbcCookie() ?? readRawCookie("_fbc"),
  };
}

/** Snapshot for create-order attribution (UTM + Meta cookies + page URL). */
export function getCheckoutAttribution(): CheckoutMetaAttribution {
  const acq = getStoredAcquisition();
  const fromUtmCookie = readUtmCookie();
  const { fbp, fbc } = getMetaBrowserIds();
  return {
    fbp,
    fbc,
    eventSourceUrl: typeof window !== "undefined" ? window.location.href.slice(0, 500) : null,
    utmSource: acq?.source ?? fromUtmCookie?.utmSource ?? null,
    utmMedium: acq?.medium ?? fromUtmCookie?.utmMedium ?? null,
    utmCampaign: acq?.campaign ?? fromUtmCookie?.utmCampaign ?? null,
    utmContent: acq?.content ?? fromUtmCookie?.utmContent ?? null,
    utmTerm: acq?.term ?? fromUtmCookie?.utmTerm ?? null,
  };
}

/** First-party cookie — 90 days so signup / OAuth still have the landing. */
export function syncAcquisitionCookie(payload?: AcquisitionPayload | null): void {
  if (typeof document === "undefined") return;
  const p = payload ?? getStoredAcquisition();
  if (!p) return;
  try {
    const compact = {
      bucket: p.bucket,
      channel: p.channel,
      source: p.source ?? undefined,
      medium: p.medium ?? undefined,
      campaign: p.campaign ?? undefined,
      content: p.content ?? undefined,
      term: p.term ?? undefined,
      clickId: p.clickId ?? undefined,
      clickIdType: p.clickIdType ?? undefined,
      landingPath: p.landingPath ?? undefined,
      device: p.device ?? undefined,
      referrer: p.referrer ?? undefined,
      capturedAt: p.capturedAt,
    };
    const val = toBase64Url(JSON.stringify(compact));
    document.cookie = `${COOKIE_NAME}=${val}; Path=/; Max-Age=${COOKIE_MAX_AGE_SEC}; SameSite=Lax${cookieSecureSuffix()}`;
    syncUtmCookie(p);
  } catch {
    // ignore
  }
}

function acquisitionFingerprint(p: AcquisitionPayload): string {
  return [
    p.bucket,
    p.channel,
    p.source ?? "",
    p.medium ?? "",
    p.campaign ?? "",
    p.clickId ?? "",
    p.landingPath ?? "",
  ].join("|");
}

/** Capture first real source. Safe to call on every navigation (no-op when unchanged). */
export function captureAcquisitionOnce(): AcquisitionPayload {
  ensureMetaFbcCookie();
  const incoming = classifyAcquisition();
  const stored = readStored()?.payload ?? null;
  const fromCookie = readCookiePayload();
  const existing = pickStrongerAcquisition(stored, fromCookie);
  const next = existing && !isStrongerAcquisition(existing, incoming) ? existing : incoming;
  // Avoid rewriting localStorage + cookie on every SPA route when first-touch is stable.
  if (existing && acquisitionFingerprint(existing) === acquisitionFingerprint(next)) {
    syncUtmCookie(existing);
    ensureMetaFbcCookie();
    return existing;
  }
  writeStored(next);
  syncAcquisitionCookie(next);
  ensureMetaFbcCookie();
  return next;
}

export function getStoredAcquisition(): AcquisitionPayload | null {
  return pickStrongerAcquisition(readStored()?.payload ?? null, readCookiePayload());
}
