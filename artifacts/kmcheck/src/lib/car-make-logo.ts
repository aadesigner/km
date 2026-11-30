/**
 * Resolve manufacturer logos for UI fallbacks (reports without photos, checkout title).
 * Uses the MIT-indexed car-logos-dataset via jsDelivr; trademarks remain with their owners.
 *
 * Efficiency:
 * - Only emit URLs for allowlisted slugs (no speculative 404s).
 * - Pin CDN to a commit SHA for stable long-lived CDN cache.
 * - Memoize make → URL and remember session failures so remounts do not retry.
 */

import { CAR_MAKE_LOGO_SLUGS } from "./car-make-logo-slugs";

/** Pinned dataset revision — do not use @master (breaks CDN caching / reproducibility). */
const LOGO_CDN =
  "https://cdn.jsdelivr.net/gh/filippofilip95/car-logos-dataset@e3abce1356030bda9f4a611f632d96127ae1a93a/logos/thumb";

const MAX_RESOLVE_CACHE = 64;
const MAX_FAILED_SLUGS = 64;

/** Short / alternate make labels → dataset slug. */
const MAKE_LOGO_ALIASES: Record<string, string> = {
  vw: "volkswagen",
  "vw volkswagen": "volkswagen",
  mercedes: "mercedes-benz",
  "mercedes benz": "mercedes-benz",
  benz: "mercedes-benz",
  mb: "mercedes-benz",
  amg: "mercedes-benz",
  chevy: "chevrolet",
  "range rover": "land-rover",
  rangerover: "land-rover",
  landrover: "land-rover",
  "rolls royce": "rolls-royce",
  rollsroyce: "rolls-royce",
  "aston martin": "aston-martin",
  astonmartin: "aston-martin",
  "alfa romeo": "alfa-romeo",
  alfa: "alfa-romeo",
  "great wall": "great-wall",
  gwm: "great-wall",
  "ssang yong": "ssangyong",
  "ssang-yong": "ssangyong",
  "li auto": "li-auto",
  lixiang: "li-auto",
  "li-xiang": "li-auto",
  "xpeng motors": "xpeng",
  "bmw i": "bmw",
  bmwi: "bmw",
  "bmw m": "bmw-m",
  ldv: "maxus",
  maruti: "suzuki",
  "maruti suzuki": "suzuki",
  moskvich: "lada",
  moskvitch: "lada",
  vaz: "lada",
  "general motors": "gmc",
  gm: "gmc",
  "ds automobiles": "ds",
  "fiat abarth": "abarth",
};

const resolveCache = new Map<string, string | null>();
const failedSlugs = new Set<string>();

function rememberResolve(key: string, value: string | null): string | null {
  if (resolveCache.size >= MAX_RESOLVE_CACHE && !resolveCache.has(key)) {
    const oldest = resolveCache.keys().next().value;
    if (oldest !== undefined) resolveCache.delete(oldest);
  }
  resolveCache.set(key, value);
  return value;
}

function rememberFailedSlug(slug: string): void {
  if (!slug) return;
  if (failedSlugs.size >= MAX_FAILED_SLUGS && !failedSlugs.has(slug)) {
    const oldest = failedSlugs.values().next().value;
    if (oldest !== undefined) failedSlugs.delete(oldest);
  }
  failedSlugs.add(slug);
}

export function markCarMakeLogoFailed(urlOrSlug: string): void {
  if (!urlOrSlug) return;
  const slug = urlOrSlug.includes("/")
    ? (urlOrSlug.split("/").pop()?.replace(/\.png$/i, "") ?? "")
    : urlOrSlug;
  if (!slug) return;
  rememberFailedSlug(slug);
  // Drop positive cache entries that pointed at this slug.
  for (const [key, value] of resolveCache) {
    if (value && value.endsWith(`/${slug}.png`)) resolveCache.set(key, null);
  }
}

export function isCarMakeLogoFailed(urlOrSlug: string): boolean {
  if (!urlOrSlug) return true;
  const slug = urlOrSlug.includes("/")
    ? (urlOrSlug.split("/").pop()?.replace(/\.png$/i, "") ?? "")
    : urlOrSlug;
  return !slug || failedSlugs.has(slug);
}

export function slugifyCarMake(make: string): string {
  return make
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function normalizeMakeKey(make: string): string {
  return make
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[_/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function acceptSlug(slug: string | null | undefined): string | null {
  if (!slug) return null;
  if (failedSlugs.has(slug)) return null;
  if (!CAR_MAKE_LOGO_SLUGS.has(slug)) return null;
  return slug;
}

export function resolveCarMakeLogoSlug(make: string | null | undefined): string | null {
  if (!make) return null;
  const trimmed = make.trim();
  if (!trimmed) return null;

  const key = normalizeMakeKey(trimmed);
  if (!key) return null;

  const aliased =
    MAKE_LOGO_ALIASES[key] ??
    MAKE_LOGO_ALIASES[key.replace(/-/g, " ")];
  const fromAlias = acceptSlug(aliased);
  if (fromAlias) return fromAlias;

  return acceptSlug(slugifyCarMake(trimmed));
}

export function resolveCarMakeLogoUrl(make: string | null | undefined): string | null {
  if (!make) return null;
  const cacheKey = normalizeMakeKey(make);
  if (!cacheKey) return null;

  if (resolveCache.has(cacheKey)) {
    return resolveCache.get(cacheKey) ?? null;
  }

  const slug = resolveCarMakeLogoSlug(make);
  if (!slug) return rememberResolve(cacheKey, null);
  return rememberResolve(cacheKey, `${LOGO_CDN}/${slug}.png`);
}

/** Test-only: clear session memo / failure memory. */
export function resetCarMakeLogoSessionStateForTests(): void {
  resolveCache.clear();
  failedSlugs.clear();
}
