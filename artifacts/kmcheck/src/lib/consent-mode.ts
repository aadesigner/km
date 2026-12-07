/**
 * Google Consent Mode v2 — ads/analytics granted by default (no consent banner).
 * Still emits consent defaults before gtag so tags see an explicit grant.
 */

export type ConsentStorageState = "granted" | "denied";

export type ConsentChoice = {
  ad_storage: ConsentStorageState;
  ad_user_data: ConsentStorageState;
  ad_personalization: ConsentStorageState;
  analytics_storage: ConsentStorageState;
};

export const CONSENT_STORAGE_KEY = "kmcheck_consent_v2";

const GRANTED: ConsentChoice = {
  ad_storage: "granted",
  ad_user_data: "granted",
  ad_personalization: "granted",
  analytics_storage: "granted",
};

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

function ensureGtagStub(): void {
  if (typeof window === "undefined") return;
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== "function") {
    window.gtag = function gtag(...args: unknown[]) {
      window.dataLayer!.push(args);
    };
  }
}

/** Once per page lifetime (reset when public analytics tags are torn down). */
let consentDefaultApplied = false;

/**
 * Must run before GTM / gtag.js load. Grants ads + analytics storage.
 * Idempotent — only one default per load.
 */
export function applyConsentDefaults(): void {
  if (typeof window === "undefined") return;
  if (consentDefaultApplied) return;
  ensureGtagStub();
  window.gtag!("consent", "default", {
    ...GRANTED,
    wait_for_update: 0,
  });
  // Overwrite any prior reject stored by the old banner so Ads stays allowed.
  try {
    localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(GRANTED));
  } catch {
    /* private mode / quota */
  }
  consentDefaultApplied = true;
}

/** Call when gtag is torn down (e.g. entering dashboard) so public re-entry re-defaults. */
export function resetConsentDefaultsApplied(): void {
  consentDefaultApplied = false;
}
