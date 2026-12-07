/**
 * Google Consent Mode v2 — defaults denied until the visitor chooses.
 * Applied before GTM / gtag / Ads tags so EU traffic respects the banner.
 */

export type ConsentStorageState = "granted" | "denied";

export type ConsentChoice = {
  ad_storage: ConsentStorageState;
  ad_user_data: ConsentStorageState;
  ad_personalization: ConsentStorageState;
  analytics_storage: ConsentStorageState;
};

export const CONSENT_STORAGE_KEY = "kmcheck_consent_v2";

const DENIED: ConsentChoice = {
  ad_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
  analytics_storage: "denied",
};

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

function isConsentChoice(value: unknown): value is ConsentChoice {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  const keys: (keyof ConsentChoice)[] = [
    "ad_storage",
    "ad_user_data",
    "ad_personalization",
    "analytics_storage",
  ];
  return keys.every((k) => v[k] === "granted" || v[k] === "denied");
}

export function readStoredConsent(): ConsentChoice | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return isConsentChoice(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeStoredConsent(choice: ConsentChoice): void {
  try {
    localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(choice));
  } catch {
    /* private mode / quota */
  }
}

export function consentAcceptAll(): ConsentChoice {
  return { ...GRANTED };
}

export function consentRejectNonEssential(): ConsentChoice {
  return { ...DENIED };
}

/** Once per page lifetime (reset when public analytics tags are torn down). */
let consentDefaultApplied = false;

/**
 * Must run before GTM / gtag.js load. Uses wait_for_update so the banner can
 * grant consent before tags send cookies. Idempotent — only one default per load.
 */
export function applyConsentDefaults(): void {
  if (typeof window === "undefined") return;
  if (consentDefaultApplied) return;
  ensureGtagStub();
  const stored = readStoredConsent();
  window.gtag!("consent", "default", {
    ad_storage: stored?.ad_storage ?? "denied",
    ad_user_data: stored?.ad_user_data ?? "denied",
    ad_personalization: stored?.ad_personalization ?? "denied",
    analytics_storage: stored?.analytics_storage ?? "denied",
    wait_for_update: stored ? 0 : 500,
  });
  if (stored) {
    window.gtag!("consent", "update", stored);
  }
  consentDefaultApplied = true;
}

/** Call when gtag is torn down (e.g. entering dashboard) so public re-entry re-defaults. */
export function resetConsentDefaultsApplied(): void {
  consentDefaultApplied = false;
}

export function updateGoogleConsent(choice: ConsentChoice): void {
  if (typeof window === "undefined") return;
  ensureGtagStub();
  writeStoredConsent(choice);
  window.gtag!("consent", "update", choice);
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({
    event: "consent_update",
    ...choice,
  });
}
