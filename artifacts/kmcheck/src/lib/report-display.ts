/**
 * Shared rules for VIN report UI: hide fields/sections when the provider
 * has no real value (null, "No information", empty strings, etc.).
 */

import { isDateOnlyRegistryTitle, isRecallRegistryEvent } from "@/lib/registry-history";
import { sanitizeReportIsoDate } from "@/lib/encar-date-repair";
import { extractHistoryPeriodDate } from "@/lib/history-sort";
import {
  isKoreanSourcedAccidentType,
  normalizeAmountCurrency,
  sanitizeCostBreakdownAmount,
} from "@/lib/korean-currency";
import { stripInsuranceCostBreakdownFromDescription } from "@/lib/insurance-claims";
import { translateKoreanProviderText } from "@/lib/korean-provider-text";
import {
  sanitizeHistoryEventDescription,
  sanitizeHistoryEventSubtitle,
  sanitizeHistoryEventTitle,
  sanitizeRegistryDetailLabel,
} from "@/lib/sanitize-history-dump";
import { parseKmFromText } from "@workspace/odometer-resolve";
import {
  normalizeKrwAmountText,
  resolveRegistryDisplayMileage,
  resolveRegistryDisplayAmount,
  sanitizeKoreanRepairAmountText,
  formatKoreanListPriceAmountText,
  isRegistryRepairCostLabel,
  sanitizeKoreanRepairKrwAmount,
  stripRegistrySubtitleNoise,
  sanitizeRegistryLocation,
  REGISTRY_TYPES_WITHOUT_MILEAGE,
  REGISTRY_MILEAGE_FIELD_PATTERN,
} from "@workspace/korean-registry";
import {
  parseKoreanPeriodEndIso,
  parseKoreanYmdToIso,
} from "@/lib/korean-provider-text";
import {
  dedupeAccidents,
  dedupeAuctionHistory,
  dedupeInsuranceClaims,
  dedupeMileageHistory,
  dedupeOwnerHistory,
  dedupeRegistryHistory,
  dedupeServiceHistory,
  type AccidentLike,
  type AuctionHistoryLike,
  type InsuranceClaimLike,
  type MileageHistoryLike,
  type OwnerHistoryLike,
  type RegistryHistoryLike,
  type ServiceHistoryLike,
} from "@/lib/history-dedupe";

export type { AccidentLike, AuctionHistoryLike, InsuranceClaimLike, MileageHistoryLike, OwnerHistoryLike, RegistryHistoryLike, ServiceHistoryLike };

/** Auction-house / marketplace brands — never use these as report "titles". */
const AUCTION_MARKETPLACE_PART =
  /^(copart|iaai|insurance\s*auto\s*auctions?|encar|manheim|autobell|european\s*marketplace|marketplace)$/i;

/** Trivial sale-state words that read as junk titles next to "Auction Record". */
const TRIVIAL_LOT_STATUS_PART =
  /^(sold|sale|listing|listed|closed|ended|price\s*history)$/i;

/**
 * Clean auction status for UI.
 * Not a VIN extraction bug — older rows concatenated marketplace + status
 * ("Copart · Sold"). Strip house names, lot ids, and trivial sale words so
 * we never show titles like "IAAI · Sold" / "Copart · Sold".
 */
export function sanitizeAuctionLotStatus(status: string | null | undefined): string | null {
  const raw = cleanDisplayText(status);
  if (!raw) return null;
  const cleaned = raw
    .replace(/\blot\s*#?\s*[A-Z0-9-]{4,}\b/gi, "")
    // Numeric or alphanumeric lot tokens (#72438206, #DEMO-022576-1)
    .replace(/#\s*[A-Z0-9][A-Z0-9-]{3,}\b/gi, "")
    // Demo / playground lot ids without a leading hash
    .replace(/\bDEMO-[A-Z0-9-]{3,}\b/gi, "")
    .replace(/\s*[·•|]\s*/g, " · ")
    .replace(/^(?:\s*[·•|]\s*)+|(?:\s*[·•|]\s*)+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!cleaned) return null;

  const parts = cleaned
    .split(/\s*·\s*/)
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) => !AUCTION_MARKETPLACE_PART.test(part))
    .filter((part) => !TRIVIAL_LOT_STATUS_PART.test(part));
  const joined = parts.join(" · ").trim();
  return joined || null;
}

const US_STATE_ABBR =
  /\b(A[LKZR]|C[AOT]|D[EC]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEHINOST]|N[CDEHJMVY]|O[HKR]|P[AWR]|RI|S[CD]|T[NX]|UT|V[AIT]|W[AIVY])\b/i;

const NON_US_COUNTRY_RE =
  /\b(germany|deutschland|de|south\s*korea|korea|kr|japan|jp|france|fr|italy|it|spain|es|poland|pl|netherlands|nl|belgium|be|austria|at|switzerland|ch|sweden|se|norway|no|denmark|dk|finland|fi|united\s*kingdom|england|uk|gb|china|cn|taiwan|tw|australia|au)\b/i;

const US_CITY_RE =
  /\b(houston|dallas|austin|los\s*angeles|new\s*york|chicago|miami|atlanta|seattle|phoenix|denver|boston|detroit)\b/i;

/** Strip playground placeholder place names ("Demo region"). */
function scrubDemoPlaceText(value: string | null | undefined): string | null {
  const raw = cleanDisplayText(value);
  if (!raw) return null;
  const cleaned = raw
    .replace(/\bdemo\s*region\b/gi, "")
    .replace(/\bdemo\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[,;\s]+|[,;\s]+$/g, "")
    .trim();
  return cleaned || null;
}

/**
 * Fix mashed auction locations (e.g. "Houston, TX, Demo region, Germany"):
 * keep marketplace country for non-US auctions, US place for Copart/IAAI.
 */
export function sanitizeAuctionPlaceFields(entry: {
  city?: string | null;
  state?: string | null;
  country?: string | null;
  lotStatus?: string | null;
}): { city: string | null; state: string | null; country: string | null } {
  let city = scrubDemoPlaceText(entry.city);
  let state = scrubDemoPlaceText(entry.state);
  let country = cleanDisplayText(entry.country);

  const placeBlob = `${city ?? ""} ${state ?? ""}`;
  const usLooking = US_STATE_ABBR.test(placeBlob) || US_CITY_RE.test(placeBlob);
  const nonUsCountry = country ? NON_US_COUNTRY_RE.test(country) : false;
  const status = (entry.lotStatus ?? "").toLowerCase();
  const usAuction = /copart|iaai/.test(status);

  if (usLooking && nonUsCountry) {
    if (usAuction) {
      country = "USA";
    } else {
      // lotStatus is often just "Sold" now — still drop Houston+DE mashups.
      city = null;
      state = null;
    }
  }

  return { city, state, country };
}

/** Chart-only price_history rows should not appear as auction records. */
export function isPriceHistoryAuctionEntry(entry: { lotStatus?: string | null }): boolean {
  return /^price\s*history$/i.test((entry.lotStatus ?? "").trim());
}

const EXACT_NON_VALUES = new Set([
  "no information",
  "n/a",
  "na",
  "none",
  "unknown",
  "not available",
  "not applicable",
  "—",
  "-",
  "[object object]",
]);

export function isDisplayableValue(value: unknown): boolean {
  if (value == null) return false;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "boolean") return true;
  const s = String(value).trim();
  if (!s) return false;
  if (EXACT_NON_VALUES.has(s.toLowerCase())) return false;
  if (/^no\s+.+\s+information$/i.test(s)) return false;
  return true;
}

/** Returns cleaned text or null when not displayable. */
export function cleanDisplayText(value: string | null | undefined): string | null {
  if (!isDisplayableValue(value)) return null;
  const raw = String(value).trim();
  if (!raw.includes("\n")) return raw;

  const lines = raw
    .split(/\n/)
    .map((line) => line.trim())
    .filter((line) => isDisplayableValue(line));
  if (lines.length === 0) return null;
  return lines.join(" · ");
}

/** Alias used by report pages (replaces legacy cleanStr). */
export function cleanDisplayStr(value: string | null | undefined): string | null {
  return cleanDisplayText(value);
}

export type RegistryDetailRow = { label: string; value: string };

export function sanitizeRegistryDetailRows(
  rows: RegistryDetailRow[] | null | undefined,
  eventTitle?: string | null,
): RegistryDetailRow[] {
  const titleNorm = (eventTitle ?? "").toLowerCase().replace(/[\s_-]+/g, "");
  return (rows ?? [])
    .map((row) => {
      const label = sanitizeRegistryDetailLabel(row.label);
      if (!label) return null;
      if (!isDisplayableValue(row.value)) return null;
      const valueNorm = String(row.value).toLowerCase().replace(/[\s_-]+/g, "");
      // Drop "Event type: Owner change" under an Owner change card.
      if (titleNorm && valueNorm === titleNorm) return null;
      if (/^(owner\s*#|event type|seq)$/i.test(label) && (/^\d+$/.test(String(row.value).trim()) || /owner\s*change/i.test(String(row.value)))) {
        return null;
      }
      return { label, value: row.value };
    })
    .filter((row): row is RegistryDetailRow => row != null);
}

/** Status-check noise that used to appear as fake timeline rows ("Government · Present"). */
export function isRegistryStatusCheckNoise(event: {
  title?: string | null;
  subtitle?: string | null;
  type?: string | null;
}): boolean {
  const subtitle = (event.subtitle ?? "").trim().toLowerCase();
  if (subtitle !== "present" && subtitle !== "recorded") return false;
  const type = (event.type ?? "").toLowerCase();
  if (/owner|inspection|insurance|registration|delivery|recall/.test(type)) return false;
  const title = (event.title ?? "").toLowerCase();
  return /government|special\s*usage|business|rental|taxi|official|flood|total\s*loss|theft|water/.test(title)
    || /_use|_history|usage|check/.test(type);
}

export function sanitizeRegistryHistoryEvent<T extends RegistryHistoryLike>(
  event: T,
  opts?: { listingOdometer?: number | null; vehicleYear?: number | null },
): T | null {
  if (isRegistryStatusCheckNoise(event)) return null;

  const title = sanitizeHistoryEventTitle(cleanDisplayText(event.title));
  const typeLower = String(event.type ?? "").trim().toLowerCase();
  const isFirstRegEvent =
    typeLower === "first_registration"
    || typeLower === "delivery"
    || /first\s*regist|initial\s*regist/i.test(title ?? "");
  if (
    isFirstRegEvent
    && event.date
    && !isPlausibleFirstRegistrationDate(event.date, opts?.vehicleYear)
  ) {
    // Bad KR labels sometimes stamp a late re-registration as "first registration"
    // (e.g. MY2016 → 2019 @ 1 km) and then trip false mileage-manipulated warnings.
    return null;
  }

  const details = sanitizeRegistryDetailRows(event.details, title)?.map((row) => {
    let value = row.value;
    if (isRegistryRepairCostLabel(row.label)) {
      value = sanitizeKoreanRepairAmountText(row.value) ?? row.value;
    } else if (/list price|delivery price|new car shipping|신차\s*정가|신차\s*출고가/i.test(row.label)) {
      // Hide implausible new-car prices (e.g. ₩10,230 → "$7") instead of showing them.
      value = formatKoreanListPriceAmountText(row.value) ?? "";
    } else if (isRegistryAmountDetailRow(row.label)) {
      value = formatKoreanListPriceAmountText(row.value)
        ?? normalizeKrwAmountText(row.value)
        ?? row.value;
    } else {
      value = sanitizeHistoryEventSubtitle(row.value, title) ?? row.value;
    }
    return { ...row, value };
  }).filter((row) => Boolean(row.value?.trim()));
  const amount = resolveRegistryDisplayAmount({ ...event, details });
  const location = sanitizeRegistryLocation(cleanDisplayText(event.location));
  let date = cleanDisplayText(event.date);

  const inferredMileage = registryEventMileageKm({
    mileage: event.mileage,
    title: event.title,
    subtitle: event.subtitle,
    details,
  });
  const displayMileage = resolveRegistryDisplayMileage(
    { ...event, mileage: inferredMileage, details },
    { listingOdometer: opts?.listingOdometer },
  );

  let subtitle = cleanRegistrySubtitleNoise(
    stripRegistrySubtitleNoise(
      sanitizeHistoryEventSubtitle(cleanDisplayText(event.subtitle), title),
      displayMileage,
    ),
    title,
  );
  // Date-only "subtitles" are provider echo of the event date (common on KR recalls).
  if (subtitle && isDateOnlyRegistryTitle(subtitle)) {
    if (!date) date = cleanDisplayText(event.date) ?? subtitle;
    subtitle = null;
  }

  // Uninsured periods often arrive with date=null and the range only in subtitle
  // ("2025-12~2026-06" / "2016년 12월 ~ 2018년 06월"). Copy into date for sort.
  if (!date) {
    const periodDate =
      extractHistoryPeriodDate(subtitle)
      ?? extractHistoryPeriodDate(cleanDisplayText(event.subtitle))
      ?? parseKoreanPeriodEndIso(subtitle)
      ?? parseKoreanPeriodEndIso(cleanDisplayText(event.subtitle));
    if (periodDate) {
      date = periodDate;
      if (
        extractHistoryPeriodDate(subtitle) === periodDate
        || parseKoreanPeriodEndIso(subtitle) === periodDate
      ) {
        subtitle = null;
      }
    }
  }

  // Insurance / repair cards often keep the real day only in details (발생일자 / 입고일자).
  if (!date) {
    const fromDetails = dateFromRegistryDetails(details);
    if (fromDetails) date = fromDetails;
  }

  // Drop "Description: November 29, 2021" rows — date already shown as Recall date / card date.
  const cleanedDetails = details.filter((row) => {
    if (!isDateOnlyRegistryTitle(row.value)) return true;
    if (/date|일자|일시|post\s*date/i.test(row.label)) return true; // keep real date fields
    if (/description|details|defect|subtitle|summary|note/i.test(row.label)) return false;
    return false;
  });

  const titleIsGeneric = !title || /^(event|no information|n\/a|unknown|-|registry event)$/i.test(title);
  const typeIsGeneric = !event.type || /^(event|other|unknown)$/i.test(String(event.type));
  const isOwnerLike = /owner|ownership/i.test(String(event.type ?? ""));
  // Owner transfers without a date (or uninsured-style period) are not timeline events.
  if (isOwnerLike && !date) return null;

  const isRecall =
    /recall/i.test(String(event.type ?? ""))
    || /recall/i.test(title ?? "")
    || isRecallRegistryEvent(event as RegistryHistoryLike);
  const titleIsRecallGeneric =
    !title
    || /^(recall|recall campaign|manufacturer recall)$/i.test(title)
    || isDateOnlyRegistryTitle(title);
  const nonDateDetails = cleanedDetails.filter(
    (row) => !/date|일자|일시|post\s*date/i.test(row.label),
  );
  // Empty recall shells (date + "Recall" + date echoed as description) are not useful —
  // the real campaign row usually arrives with the defect narrative.
  if (isRecall && !subtitle && titleIsRecallGeneric && nonDateDetails.length === 0) {
    return null;
  }

  const hasMeaningfulContent = Boolean(
    (title && !titleIsGeneric)
    || subtitle
    || displayMileage != null
    || amount
    || location
    || cleanedDetails.length > 0
    // Keep typed Korean-style rows that only have a specific type + date.
    || (!typeIsGeneric && date && !isRecall),
  );
  if (!hasMeaningfulContent) return null;

  return {
    ...event,
    title: titleIsGeneric ? null : title,
    subtitle,
    amount,
    location,
    date,
    mileage: displayMileage,
    details: cleanedDetails.length > 0 ? cleanedDetails : undefined,
  };
}

function isRegistryAmountDetailRow(label: string): boolean {
  return /repair cost|list price|delivery price|new car shipping|신차\s*정가|신차\s*출고가|총\s*수리비|수리비/i.test(label);
}

const REGISTRY_DETAIL_DATE_LABEL =
  /date of occurrence|occurrence date|발생일자|검사일자|변경일자|입고일자|완료일자|completion date|intake date|inspection date|제작일시|date of production|production date|first registration|최초\s*등록|change date|date of change/i;

function isoFromRegistryDetailValue(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const korean = parseKoreanYmdToIso(trimmed);
  if (korean) return korean;
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  const sanitized = sanitizeReportIsoDate(trimmed, null);
  return sanitized;
}

function dateFromRegistryDetails(
  details: Array<{ label?: string | null; value?: string | null }> | null | undefined,
): string | null {
  if (!details?.length) return null;
  // Prefer occurrence / inspection / intake over production / first-reg on the same card.
  const ranked = [...details].sort((a, b) => {
    const score = (label: string) => {
      if (/occurrence|발생/i.test(label)) return 0;
      if (/검사일자|inspection date|intake|입고/i.test(label)) return 1;
      if (/변경일자|change date|date of change/i.test(label)) return 2;
      if (/completion|완료/i.test(label)) return 3;
      return 4;
    };
    return score(String(a.label ?? "")) - score(String(b.label ?? ""));
  });
  for (const row of ranked) {
    const label = String(row.label ?? "");
    const value = String(row.value ?? "");
    if (!label || !value || !REGISTRY_DETAIL_DATE_LABEL.test(label)) continue;
    const iso = isoFromRegistryDetailValue(value);
    if (iso) return iso;
  }
  return null;
}

function cleanRegistrySubtitleNoise(
  subtitle: string | null,
  title: string | null,
): string | null {
  if (!subtitle) return null;
  let text = subtitle
    .replace(/\s*·\s*New car delivery price information\s*None?\b/gi, "")
    .replace(/\bNew car delivery price information\s*None?\b/gi, "")
    .replace(
      /(registration|delivery|inspection|completed|history|purchase|period)([A-Z])/g,
      "$1 $2",
    )
    .replace(/\s*·\s*·+/g, " · ")
    .replace(/^\s*·\s*|\s*·\s*$/g, "")
    .trim();

  if (!text) return null;

  const norm = (s: string) =>
    s.toLowerCase().replace(/[\s_/·•|:.-]+/g, "").replace(/none$/i, "");
  if (title && norm(text) === norm(title)) return null;
  // "Uninsured period: …" under an Uninsured period title — keep only if more than the title echo.
  if (title && /uninsured|미가입/i.test(title)) {
    const rest = text.replace(new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig"), "").trim();
    if (!rest || /^[:·\s-]*$/.test(rest)) return null;
  }
  return text || null;
}

export function sanitizeRegistryHistory<T extends RegistryHistoryLike>(
  events: T[] | null | undefined,
  vehicleYear?: number | null,
  opts?: { listingOdometer?: number | null },
): T[] {
  return dedupeRegistryHistory(
    (events ?? [])
      .filter((event) => !isRecallRegistryEvent(event))
      .map((event) => sanitizeRegistryHistoryEvent(event, {
        ...opts,
        vehicleYear,
      }))
      .filter((event): event is T => event != null),
    vehicleYear,
  );
}

/** Korean recalls stored separately from the registry timeline. */
export function sanitizeRecallHistory<T extends RegistryHistoryLike>(
  events: T[] | null | undefined,
  vehicleYear?: number | null,
): T[] {
  return dedupeRegistryHistory(
    (events ?? [])
      .filter((event) => isRecallRegistryEvent(event))
      .map((event) => sanitizeRegistryHistoryEvent({ ...event, type: "recall" }))
      .filter((event): event is T => event != null),
    vehicleYear,
  );
}

/** Fill missing registry dates when another timeline has the same mileage reading. */
export function enrichRegistryHistoryDates<T extends RegistryHistoryLike>(
  events: T[],
  sources: Array<{ date?: string | null; mileage?: number | null; odometer?: number | null }>,
  vehicleYear?: number | null,
): T[] {
  const dateByKm = new Map<number, string>();
  for (const src of sources) {
    const km = src.mileage ?? src.odometer;
    if (km == null || km <= 0) continue;
    const iso = sanitizeReportIsoDate(src.date ?? null, vehicleYear);
    if (iso) dateByKm.set(km, iso);
  }
  if (dateByKm.size === 0) return events;

  return events.map((event) => {
    if (event.date || event.mileage == null || event.mileage <= 0) return event;
    const inferred = dateByKm.get(event.mileage);
    return inferred ? { ...event, date: inferred } : event;
  });
}

export function isMeaningfulOwnerEntry(entry: OwnerHistoryLike): boolean {
  return Boolean(
    cleanDisplayText(entry.date)
    || cleanDisplayText(entry.location)
    || entry.mileage != null
    || entry.auctionPrice != null
    || cleanDisplayText(entry.lotStatus)
    || cleanDisplayText(entry.condition),
  );
}

export function sanitizeOwnerHistory<T extends OwnerHistoryLike>(
  entries: T[] | null | undefined,
  vehicleYear?: number | null,
): T[] {
  return dedupeOwnerHistory(
    (entries ?? [])
      .filter(isMeaningfulOwnerEntry)
      .map((entry) => ({
        ...entry,
        date: cleanDisplayText(entry.date),
        location: cleanDisplayText(entry.location),
        lotStatus: sanitizeAuctionLotStatus(entry.lotStatus),
        condition: cleanDisplayText(entry.condition),
      })),
    vehicleYear,
  );
}

const FIRST_REG_SOURCE = "First registration";

export function sanitizeMileageHistory<T extends MileageHistoryLike>(
  entries: T[] | null | undefined,
  vehicleYear?: number | null,
): T[] {
  return dedupeMileageHistory(
    (entries ?? [])
      .map((entry) => {
        const raw = entry.odometer ?? (entry as { mileage?: number | null }).mileage;
        const odometer =
          raw == null || (typeof raw === "string" && raw === "") ? null : Number(raw);
        return {
          ...entry,
          odometer: odometer != null && Number.isFinite(odometer) && odometer > 0 ? odometer : entry.odometer,
        };
      })
      .filter((e) => {
        const odo = e.odometer ?? (e as { mileage?: number | null }).mileage;
        return odo != null && Number(odo) > 0;
      })
      .map((entry) => {
        const rawSource = cleanDisplayText(entry.source);
        // Legacy local Carstat lots often omitted `source` while still carrying listing
        // sale chips (₩ price, run_and_drives). Treat missing/listing/marketplace as
        // km+date only — sale price/condition belong on the auction timeline.
        const isNaAuction = /^na_auction$/i.test(rawSource ?? "");
        // Missing source on sale-lot rows → "Sale listing" (not the opaque internal "listing").
        const source = rawSource
          || (isNaAuction ? "na_auction" : "Sale listing");
        const normalizedSource = /^listing$/i.test(source) ? "Sale listing" : source;
        const stripSaleMeta = !isNaAuction;
        return {
          ...entry,
          odometer: entry.odometer ?? (entry as { mileage?: number | null }).mileage,
          date: cleanDisplayText(entry.date),
          source: normalizedSource,
          condition: stripSaleMeta ? null : cleanDisplayText(entry.condition),
          damage: stripSaleMeta ? null : cleanDisplayText(entry.damage),
          primaryDamage: stripSaleMeta ? null : cleanDisplayText(entry.primaryDamage),
          secondaryDamage: stripSaleMeta ? null : cleanDisplayText(entry.secondaryDamage),
          lotStatus: stripSaleMeta ? null : sanitizeAuctionLotStatus(entry.lotStatus),
          titleStatus: stripSaleMeta ? null : cleanDisplayText(entry.titleStatus),
          location: cleanDisplayText(entry.location),
          description: cleanDisplayText(entry.description),
          // Never show listing/auction sale amounts on the mileage timeline.
          auctionPrice: null,
          currency: null,
        };
      }),
    vehicleYear,
  );
}

function registryMileageSource(
  type?: string | null,
  title?: string | null,
): string {
  const t = (type ?? "").trim().toLowerCase();
  if (t === "inspection") return "Korean inspection";
  if (t === "owner_change") return "Korean ownership";
  if (t === "export") return "Export declaration";
  if (t === "first_registration" || t === "delivery") return FIRST_REG_SOURCE;
  if (/export/i.test(title ?? "")) return "Export declaration";
  if (/inspect/i.test(title ?? "")) return "Korean inspection";
  return "Korean registry";
}

/**
 * Local Carstat keeps KOTSA/Encar km on registryHistory only. Mirror dated registry
 * readings into the mileage timeline (same idea as VHR Korean insurance).
 *
 * Do not skip solely because the same km already exists on another date — a later
 * listing scrape often reuses the ownership odometer. Cross-date collapse in
 * dedupeMileageHistory then keeps the stronger Korean ownership/registry row.
 */
function registryEventMileageKm(event: {
  mileage?: number | null;
  title?: string | null;
  subtitle?: string | null;
  details?: Array<{ label?: string | null; value?: string | null }> | null;
}): number | null {
  const direct = Number(event.mileage);
  if (Number.isFinite(direct) && direct > 0 && direct < 1_000_000) return Math.round(direct);

  for (const row of event.details ?? []) {
    const label = String(row.label ?? "");
    const value = String(row.value ?? "");
    if (!value) continue;
    // Explicit mileage field: allow "86,730 km" or bare digits on that label only.
    if (REGISTRY_MILEAGE_FIELD_PATTERN.test(label)) {
      const parsed = parseKmFromText(value);
      if (parsed != null && parsed > 0 && parsed < 1_000_000) return parsed;
      const bare = value.trim();
      if (
        !/년|월|won|krw|₩|만원/i.test(bare)
        && (/^\d{1,3}(?:,\d{3})*$|^\d{1,6}$/.test(bare))
      ) {
        const n = Number(bare.replace(/,/g, ""));
        if (Number.isFinite(n) && n > 0 && n < 1_000_000) return Math.round(n);
      }
      continue;
    }
    // Non-mileage fields: only a clear "… km" token (never dates/amounts).
    const parsed = parseKmFromText(value);
    if (parsed != null && parsed > 0 && parsed < 1_000_000) return parsed;
  }

  // Subtitle/title must include an explicit km token — not year/period digits.
  const fromSubtitle = parseKmFromText(event.subtitle);
  if (fromSubtitle != null && fromSubtitle < 1_000_000) return fromSubtitle;
  const fromTitle = parseKmFromText(event.title);
  if (fromTitle != null && fromTitle < 1_000_000) return fromTitle;
  // Hangul "주행거리 66,075" without latin "km"
  for (const text of [event.subtitle, event.title]) {
    if (!text) continue;
    const hangul = String(text).match(/주행거리\s*[:：]?\s*([\d,]+)/);
    if (!hangul?.[1]) continue;
    const n = Number(hangul[1].replace(/,/g, ""));
    if (Number.isFinite(n) && n > 0 && n < 1_000_000) return Math.round(n);
  }
  return null;
}

export function ensureRegistryMileageHistory<T extends MileageHistoryLike>(
  mileage: T[],
  registry?: Array<{
    date?: string | null;
    type?: string | null;
    title?: string | null;
    subtitle?: string | null;
    mileage?: number | null;
    details?: Array<{ label?: string | null; value?: string | null }> | null;
  }> | null,
  vehicleYear?: number | null,
): T[] {
  if (!registry?.length) return mileage;

  const existingKeys = new Set(
    mileage.map((row) => {
      const odo = Number(row.odometer);
      const date = cleanDisplayText(row.date) ?? "";
      return Number.isFinite(odo) && odo > 0 ? `${date}|${Math.round(odo)}` : "";
    }).filter(Boolean),
  );

  const extras: T[] = [];
  for (const event of registry) {
    const type = (event.type ?? "").trim().toLowerCase();
    if (REGISTRY_TYPES_WITHOUT_MILEAGE.has(type)) continue;
    const title = cleanDisplayText(event.title);
    const isFirstRegEvent =
      type === "first_registration"
      || type === "delivery"
      || /first\s*regist|initial\s*regist/i.test(title ?? "");
    const km = registryEventMileageKm(event);
    if (km == null || km <= 0) continue;
    // Dates often live only on Hangul detail rows (검사일자) — promote before skipping.
    const date =
      cleanDisplayText(event.date)
      ?? dateFromRegistryDetails(event.details);
    if (!date) continue;
    // Late KR "first registration" @ 1 km (re-reg mislabel) must not enter the odometer chart.
    if (isFirstRegEvent && !isPlausibleFirstRegistrationDate(date, vehicleYear)) continue;
    const rounded = Math.round(km);
    const key = `${date}|${rounded}`;
    if (existingKeys.has(key)) continue;
    extras.push({
      date,
      odometer: rounded,
      unit: "km",
      source: registryMileageSource(event.type, event.title),
    } as T);
    existingKeys.add(key);
  }

  if (extras.length === 0) return mileage;
  return dedupeMileageHistory([...mileage, ...extras], vehicleYear);
}

function looksLikeDateText(value: string): boolean {
  return /^\d{4}([-/]\d{1,2}([-/]\d{1,2})?)?/.test(value.trim())
    || /^\d{4}-\d{2}-\d{2}T/.test(value.trim());
}

/**
 * First registration may be at most 1 calendar year before/after model year.
 * Later "first registration" rows (e.g. MY2016 → 2019) are usually re-regs / bad labels.
 */
export function isPlausibleFirstRegistrationDate(
  date: string | null | undefined,
  vehicleYear?: number | null,
): boolean {
  if (vehicleYear == null || vehicleYear < 1980 || vehicleYear > 2100) return true;
  const iso = sanitizeReportIsoDate(date ?? null, vehicleYear);
  if (!iso || iso.length < 4) return false;
  const y = Number(iso.slice(0, 4));
  if (!Number.isFinite(y)) return false;
  return y >= vehicleYear - 1 && y <= vehicleYear + 1;
}

/** Prefer registry / extras first-registration date for the mileage timeline start. */
export function resolveFirstRegistrationDate(
  registry?: Array<{ type?: string | null; date?: string | null; title?: string | null }> | null,
  extras?: Array<{ key?: string | null; label?: string | null; value?: string | null }> | null,
  vehicleYear?: number | null,
): string | null {
  for (const row of registry ?? []) {
    const type = (row.type ?? "").trim().toLowerCase();
    const title = (row.title ?? "").trim().toLowerCase();
    if (
      type === "first_registration"
      || type === "delivery"
      || /first\s*regist|initial\s*regist/.test(title)
    ) {
      const date = cleanDisplayText(row.date);
      if (date && isPlausibleFirstRegistrationDate(date, vehicleYear)) return date;
    }
  }
  for (const extra of extras ?? []) {
    const blob = `${extra.key ?? ""} ${extra.label ?? ""}`.toLowerCase();
    if (!/first_registration|first\s*regist|initial\s*regist/.test(blob)) continue;
    const value = cleanDisplayText(extra.value);
    if (!value || !looksLikeDateText(value)) continue;
    const ym = value.match(/^(\d{4})[-/](\d{1,2})$/);
    const normalized = ym
      ? `${ym[1]}-${String(Number(ym[2])).padStart(2, "0")}-01`
      : value;
    if (isPlausibleFirstRegistrationDate(normalized, vehicleYear)) return normalized.slice(0, 10);
  }
  return null;
}

const EXPORT_MILEAGE_SOURCE_RE =
  /export\s*declaration|export\s*date|\bexport\b|수출|экспорт/i;

function isExportRegistryEvent(event: {
  type?: string | null;
  title?: string | null;
}): boolean {
  const type = (event.type ?? "").trim().toLowerCase();
  if (type === "export") return true;
  return EXPORT_MILEAGE_SOURCE_RE.test(event.title ?? "");
}

function isExportMileageSource(source?: string | null): boolean {
  return EXPORT_MILEAGE_SOURCE_RE.test(source ?? "");
}

type ExportExtraLike = {
  key?: string | null;
  label?: string | null;
  value?: string | null;
  observedAt?: string | null;
};

function normalizeExportIsoDate(raw: string | null | undefined): string | null {
  const text = cleanDisplayText(raw);
  if (!text) return null;
  const ymd = text.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (ymd) {
    const y = Number(ymd[1]);
    const m = Number(ymd[2]);
    const day = Number(ymd[3]);
    if (y >= 1980 && y <= 2100 && m >= 1 && m <= 12 && day >= 1 && day <= 31) {
      return `${ymd[1]}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  if (looksLikeDateText(text)) return text.slice(0, 10);
  return null;
}

function parseExportKmFromExtraValue(value: string | null | undefined): number | null {
  const text = String(value ?? "");
  if (!text.trim()) return null;
  const digits = text.replace(/[^\d]/g, "");
  if (!digits) return null;
  const n = Number(digits);
  if (!Number.isFinite(n) || n <= 0 || n >= 1_000_000) return null;
  return Math.round(n);
}

/** Pull export date + km from mileage rows and/or kr_export_* extras (both required for charts). */
export function resolveExportDeclarationReading(
  mileage?: Array<{ date?: string | null; odometer?: number | null; source?: string | null }> | null,
  extras?: ExportExtraLike[] | null,
): { date: string; km: number | null } | null {
  const exportMileage = (mileage ?? []).find(
    (row) => isExportMileageSource(row.source) && cleanDisplayText(row.date),
  );
  let exportDate = normalizeExportIsoDate(exportMileage?.date);
  let exportKm =
    exportMileage?.odometer != null && Number.isFinite(Number(exportMileage.odometer))
      ? Number(exportMileage.odometer)
      : null;

  for (const extra of extras ?? []) {
    const blob = `${extra.key ?? ""} ${extra.label ?? ""}`.toLowerCase();
    const observed = normalizeExportIsoDate(extra.observedAt);
    if (!exportDate) {
      if (/kr_export_date|export\s*date|export_declaration/.test(blob)) {
        exportDate = normalizeExportIsoDate(extra.value) ?? observed ?? exportDate;
      } else if (/kr_export_mileage|export\s*mileage/.test(blob) && observed) {
        // Mileage extra often carries export_date on observedAt even when the date row is missing.
        exportDate = observed;
      }
    }
    if ((exportKm == null || exportKm <= 0) && /kr_export_mileage|export\s*mileage|export.*km/.test(blob)) {
      exportKm = parseExportKmFromExtraValue(extra.value) ?? exportKm;
    }
  }

  if (!exportDate) return null;
  return {
    date: exportDate,
    km: exportKm != null && exportKm > 0 && exportKm < 1_000_000 ? Math.round(exportKm) : null,
  };
}

/**
 * When export date/mileage only exist on the mileage timeline (or kr_export_* extras),
 * still surface them on the Korean registry timeline.
 */
export function ensureExportRegistryEvent<T extends RegistryHistoryLike>(
  registry: T[],
  mileage?: Array<{ date?: string | null; odometer?: number | null; source?: string | null }> | null,
  extras?: ExportExtraLike[] | null,
): T[] {
  const reading = resolveExportDeclarationReading(mileage, extras);
  const exportKm = reading?.km ?? null;
  const exportDate = reading?.date ?? null;

  const existingIdx = registry.findIndex((row) => isExportRegistryEvent(row));
  if (existingIdx >= 0) {
    const existing = registry[existingIdx]!;
    const needsKm = (existing.mileage == null || existing.mileage <= 0) && exportKm != null && exportKm > 0;
    const needsDate = !cleanDisplayText(existing.date) && Boolean(exportDate);
    const hasMileageDetail = (existing.details ?? []).some((row) =>
      /mileage|odometer|주행거리|driving\s*distance/i.test(String(row.label ?? "")),
    );
    const needsMileageDetail =
      !hasMileageDetail
      && ((needsKm ? exportKm : existing.mileage) != null)
      && Number(needsKm ? exportKm : existing.mileage) > 0;
    if (!needsKm && !needsDate && !needsMileageDetail) return registry;
    const next = { ...existing } as T;
    if (needsDate && exportDate) next.date = exportDate;
    const kmForCard = needsKm ? exportKm : existing.mileage;
    if (needsKm && exportKm != null) {
      next.mileage = exportKm;
      if (!cleanDisplayText(next.subtitle)) {
        next.subtitle = `${exportKm.toLocaleString()} km`;
      }
    }
    if (needsMileageDetail && kmForCard != null && Number(kmForCard) > 0) {
      next.details = [
        ...(existing.details ?? []),
        { label: "Mileage", value: `${Number(kmForCard).toLocaleString()} km` },
      ];
    }
    const copy = registry.slice();
    copy[existingIdx] = next;
    return copy;
  }

  if (!exportDate) return registry;

  return [
    ...registry,
    {
      date: exportDate,
      type: "export",
      title: "Export declaration",
      subtitle: exportKm != null ? `${exportKm.toLocaleString()} km` : null,
      mileage: exportKm,
      details: [
        { label: "Date of occurrence", value: exportDate },
        ...(exportKm != null
          ? [{ label: "Mileage", value: `${exportKm.toLocaleString()} km` }]
          : []),
      ],
    } as T,
  ];
}

/**
 * If Korea export record has a dated km reading but mileageHistory never got it
 * (legacy payloads / date-format misses), inject an "Export declaration" row.
 * Undated km stays in extras only — never invent a chart point without a day.
 */
export function ensureExportMileageHistory<T extends MileageHistoryLike>(
  mileage: T[],
  extras?: ExportExtraLike[] | null,
  vehicleYear?: number | null,
): T[] {
  const reading = resolveExportDeclarationReading(mileage, extras);
  if (!reading?.date || reading.km == null || reading.km <= 0) return mileage;

  const already = mileage.some((row) => {
    if (!isExportMileageSource(row.source)) return false;
    const date = cleanDisplayText(row.date);
    const odo = Number(row.odometer);
    return date === reading.date && Number.isFinite(odo) && Math.round(odo) === reading.km;
  });
  if (already) return mileage;

  const sameKmOtherSource = mileage.some((row) => {
    const date = cleanDisplayText(row.date);
    const odo = Number(row.odometer);
    return date === reading.date && Number.isFinite(odo) && Math.round(odo) === reading.km;
  });
  // Same day+km already plotted (e.g. insurance) — still add export so the source shows,
  // unless dedupe collapses it; prefer an explicit Export declaration label.
  if (sameKmOtherSource && mileage.some((row) => isExportMileageSource(row.source))) {
    return mileage;
  }

  return dedupeMileageHistory(
    [
      ...mileage,
      {
        date: reading.date,
        odometer: reading.km,
        unit: "km",
        source: "Export declaration",
      } as T,
    ],
    vehicleYear,
  );
}

function mileageEntrySortKey(date: string | null | undefined, vehicleYear?: number | null): number {
  const iso = sanitizeReportIsoDate(date ?? null, vehicleYear ?? null);
  if (!iso) return Number.NEGATIVE_INFINITY;
  const t = Date.parse(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  return Number.isFinite(t) ? t : Number.NEGATIVE_INFINITY;
}

/** A 1 km "first registration" point must sort before every higher reading. */
function firstRegOneKmWouldRollback<T extends MileageHistoryLike>(
  entries: T[],
  firstRegDate: string | null,
  vehicleYear?: number | null,
  ignoreIndex?: number,
): boolean {
  const firstKey = mileageEntrySortKey(firstRegDate, vehicleYear);
  if (!Number.isFinite(firstKey) || firstKey === Number.NEGATIVE_INFINITY) return true;
  for (let i = 0; i < entries.length; i++) {
    if (i === ignoreIndex) continue;
    const e = entries[i]!;
    const km = Number(e.odometer);
    if (!Number.isFinite(km) || km <= 1) continue;
    const key = mileageEntrySortKey(e.date, vehicleYear);
    if (Number.isFinite(key) && key < firstKey) return true; // higher km before first-reg date
  }
  return false;
}

/**
 * Always keep a 1 km first/initial registration start when we know year (or a
 * plausible first-registration year/month). Prefer provider first-reg date;
 * fall back to YYYY-MM-01 / model-year-01-01. Never keep a late 1 km that
 * would fake a rollback (e.g. MY2016 car labeled "first registration" in 2019).
 */
export function ensureInitialRegistrationMileage<T extends MileageHistoryLike>(
  entries: T[],
  opts?: {
    firstRegistrationDate?: string | null;
    vehicleYear?: number | null;
  },
): T[] {
  const year = opts?.vehicleYear;
  const rawFirst = cleanDisplayText(opts?.firstRegistrationDate);
  const normalizedFirst = normalizeFirstRegistrationDateInput(rawFirst, year);
  const date =
    (normalizedFirst && isPlausibleFirstRegistrationDate(normalizedFirst, year)
      ? normalizedFirst
      : null)
    ?? (year != null && year >= 1980 && year <= 2100 ? `${year}-01-01` : null);

  if (!date) return entries;

  const existingIdx = entries.findIndex((entry) => Number(entry.odometer) === 1);
  if (existingIdx >= 0) {
    const existing = entries[existingIdx]!;
    const next = { ...existing } as T;
    const existingDate = cleanDisplayText(next.date);
    const useDate =
      (existingDate && isPlausibleFirstRegistrationDate(existingDate, year)
        ? normalizeFirstRegistrationDateInput(existingDate, year) ?? existingDate
        : null)
      ?? date;
    if (useDate) next.date = useDate;
    else {
      // No plausible date — drop the bogus 1 km shell rather than paint "manipulated".
      return entries.filter((_, i) => i !== existingIdx);
    }
    if (firstRegOneKmWouldRollback(entries, next.date ?? null, year, existingIdx)) {
      // Replace late/bad 1 km with a plausible model-year start when possible.
      const without = entries.filter((_, i) => i !== existingIdx);
      if (firstRegOneKmWouldRollback(without, date, year)) return without;
      return [
        ...without,
        {
          date,
          odometer: 1,
          unit: "km",
          source: FIRST_REG_SOURCE,
        } as T,
      ];
    }
    if (!/(first|initial)\s*regist/i.test(next.source ?? "")) {
      next.source = FIRST_REG_SOURCE;
    }
    if (!next.unit) next.unit = "km";
    const copy = entries.slice();
    copy[existingIdx] = next;
    return copy;
  }

  if (firstRegOneKmWouldRollback(entries, date, year)) {
    return entries;
  }

  return [
    ...entries,
    {
      date,
      odometer: 1,
      unit: "km",
      source: FIRST_REG_SOURCE,
    } as T,
  ];
}

/** Accept YYYY-MM / YYYY-MM-DD (and ISO) → YYYY-MM-01 or YYYY-MM-DD. */
function normalizeFirstRegistrationDateInput(
  raw: string | null | undefined,
  vehicleYear?: number | null,
): string | null {
  const cleaned = cleanDisplayText(raw);
  if (!cleaned) return null;
  const iso = sanitizeReportIsoDate(cleaned, vehicleYear ?? null);
  if (iso && iso.length >= 10) return iso.slice(0, 10);
  const ym = cleaned.match(/^(\d{4})[-/](\d{1,2})$/);
  if (ym) {
    const y = Number(ym[1]);
    const m = Number(ym[2]);
    if (y >= 1980 && y <= 2100 && m >= 1 && m <= 12) {
      return `${y}-${String(m).padStart(2, "0")}-01`;
    }
  }
  return iso && iso.length >= 7 ? `${iso.slice(0, 7)}-01` : null;
}

/** Localized label for mileage timeline source chips. */
export function formatMileageHistorySource(
  source: string | null | undefined,
  t: (key: string) => string,
  opts?: { isLatest?: boolean },
): string | null {
  const raw = cleanDisplayText(source);
  if (!raw) return null;
  if (/^(first|initial)\s+registration$/i.test(raw) || /^first_registration$/i.test(raw)) {
    return t("registry_field_first_registration");
  }
  if (/^(vehicle|car|automobile)\s+inspection$/i.test(raw)) {
    const label = t("provider_vehicle_inspection");
    if (label !== "provider_vehicle_inspection") return label;
  }
  if (/^inspection$/i.test(raw) || /^korean\s*inspection$/i.test(raw)) {
    const label = t("provider_inspection");
    if (label !== "provider_inspection") return label;
  }
  // Odometer from a sale/auction ad (Alpha/Beta archives) — not registry/export.
  // Top row with no real reason → show translated "Latest" instead of "Sale listing".
  if (/^(listing|sale\s*listing|marketplace(\s*listing)?)$/i.test(raw)) {
    if (opts?.isLatest) {
      const latest = t("latest");
      if (latest !== "latest") return latest;
      return "Latest";
    }
    const label = t("provider_mileage_source_sale_listing");
    if (label !== "provider_mileage_source_sale_listing") return label;
    return "Sale listing";
  }
  if (/^export(\s*declaration)?$/i.test(raw)) {
    const label = t("registry_type_export");
    if (label !== "registry_type_export") return label;
  }
  if (/^korean\s*ownership$/i.test(raw)) {
    const label = t("provider_change_owner");
    if (label !== "provider_change_owner") return label;
  }
  const translated = translateKoreanProviderText(t, raw);
  if (translated && translated !== raw) return translated;
  return raw;
}

export function isMeaningfulServiceHistoryEntry(entry: ServiceHistoryLike): boolean {
  return Boolean(
    cleanDisplayText(entry.date)
    || cleanDisplayText(entry.title)
    || cleanDisplayText(entry.location)
    || cleanDisplayText(entry.description)
    || (entry.mileage != null && Number(entry.mileage) > 0)
    || (entry.details?.length ?? 0) > 0,
  );
}

/** Auction/classified labels wrongly stored as service "location". */
function isMarketplaceServiceLocation(value: string | null | undefined): boolean {
  if (!value) return false;
  return /copart|iaai|encar|manheim|european\s*marketplace|korean\s*marketplace|us\s*auction|marketplace|auction/i
    .test(value);
}

export function sanitizeServiceHistory<T extends ServiceHistoryLike>(
  entries: T[] | null | undefined,
  vehicleYear?: number | null,
): T[] {
  return dedupeServiceHistory(
    (entries ?? [])
      .map((entry) => {
        const raw = entry.mileage;
        const mileage =
          raw == null || (typeof raw === "string" && raw === "") ? null : Number(raw);
        const details = sanitizeRegistryDetailRows(entry.details);
        const locationRaw = cleanDisplayText(entry.location);
        const location = locationRaw && !isMarketplaceServiceLocation(locationRaw) ? locationRaw : null;
        return {
          ...entry,
          mileage: mileage != null && Number.isFinite(mileage) && mileage > 0 ? mileage : null,
          date: cleanDisplayText(entry.date),
          title: cleanDisplayText(entry.title),
          location,
          description: cleanDisplayText(entry.description),
          details: details.length > 0 ? details : undefined,
        };
      })
      // Drop auction-stub "Service record" rows that only existed to show a marketplace name.
      .filter((entry) => {
        const loc = cleanDisplayText(entry.location);
        const title = cleanDisplayText(entry.title) ?? "";
        if (/^service\s*record$/i.test(title) && isMarketplaceServiceLocation(loc)) return false;
        // Legacy rows: marketplace was the location; after scrub location is null and desc is visit count.
        if (
          /^service\s*record$/i.test(title)
          && !loc
          && /recorded visits/i.test(entry.description ?? "")
          && (entry.details?.length ?? 0) === 0
        ) {
          return false;
        }
        return isMeaningfulServiceHistoryEntry(entry);
      }),
    vehicleYear,
  );
}

export function isMeaningfulAuctionEntry(entry: AuctionHistoryLike): boolean {
  return Boolean(
    cleanDisplayText(entry.date)
    || cleanDisplayText(entry.city)
    || cleanDisplayText(entry.state)
    || cleanDisplayText(entry.country)
    || cleanDisplayText(entry.condition)
    || cleanDisplayText(entry.primaryDamage)
    || cleanDisplayText(entry.secondaryDamage)
    || cleanDisplayText(entry.damage)
    || cleanDisplayText(entry.titleStatus)
    || cleanDisplayText(entry.lotStatus)
    || entry.openingBid != null
    || entry.buyNowPrice != null
    || entry.finalPrice != null,
  );
}

export function sanitizeAuctionHistory<T extends AuctionHistoryLike>(
  entries: T[] | null | undefined,
  vehicleYear?: number | null,
): T[] {
  return dedupeAuctionHistory(
    (entries ?? [])
      .filter((entry) => !isPriceHistoryAuctionEntry(entry))
      .filter(isMeaningfulAuctionEntry)
      .map((entry) => {
        // Place heuristics need the raw marketplace token before status sanitization.
        const place = sanitizeAuctionPlaceFields(entry);
        return {
          ...entry,
          lotStatus: sanitizeAuctionLotStatus(entry.lotStatus),
          city: place.city,
          state: place.state,
          country: place.country,
        };
      }),
    vehicleYear,
  );
}

export function isMeaningfulAccidentEntry(entry: AccidentLike): boolean {
  return Boolean(cleanDisplayText(entry.date));
}

export function sanitizeAccidents<T extends AccidentLike>(
  accidents: T[] | null | undefined,
  vehicleYear?: number | null,
  vehicleCountry?: string | null,
): T[] {
  const dropKorean = isNorthAmericanVehicleCountry(vehicleCountry);
  return dedupeAccidents(
    (accidents ?? [])
      .filter((entry) => entry.type !== "flood" && entry.primaryDamage !== "water_flood")
      .filter(isMeaningfulAccidentEntry)
      .filter((entry) => {
        if (!dropKorean) return true;
        if (/^KR$/i.test(String(entry.country ?? ""))) return false;
        if (/korean insurance/i.test(String(entry.description ?? ""))) return false;
        if (
          isKoreanSourcedAccidentType(entry.type)
          && normalizeAmountCurrency(entry.currency) === "KRW"
        ) {
          return false;
        }
        return true;
      })
      .map((entry) => {
        const currency = normalizeAmountCurrency(entry.currency);
        const breakdownOpts = {
          currency: currency === "USD" || currency === "EUR" ? currency : "KRW" as const,
        };
        return {
          ...entry,
          description: sanitizeHistoryEventDescription(entry.description) ?? entry.description,
          // Keep provider KRW cleanup for Korean-sourced rows without an explicit USD tag.
          lossAmount:
            isKoreanSourcedAccidentType(entry.type)
            && currency !== "USD"
              ? sanitizeKoreanRepairKrwAmount(entry.lossAmount ?? null)
              : entry.lossAmount,
          // Drop Carstat $0/$1 parts/labor/paint crumbs; keep the accident itself.
          partCost: sanitizeCostBreakdownAmount(entry.partCost, breakdownOpts),
          laborCost: sanitizeCostBreakdownAmount(entry.laborCost, breakdownOpts),
          paintingCost: sanitizeCostBreakdownAmount(entry.paintingCost, breakdownOpts),
        };
      }),
    vehicleYear,
  );
}

export function isMeaningfulInsuranceClaim(entry: InsuranceClaimLike): boolean {
  return Boolean(
    cleanDisplayText(entry.date)
    || cleanDisplayText(entry.type)
    || entry.lossAmount != null
    || entry.partCost != null
    || entry.laborCost != null
    || entry.paintingCost != null
    || cleanDisplayText(entry.description),
  );
}

function isNorthAmericanVehicleCountry(country: string | null | undefined): boolean {
  return /united\s*states|\busa?\b|canada|mexico|\bus\b|\bca\b|\bmx\b/i.test(String(country ?? ""));
}

/** KRW / Encar insurance rows must not appear on USA/Canada-origin reports. */
export function isKoreanMarketInsuranceClaim(entry: InsuranceClaimLike): boolean {
  const currency = normalizeAmountCurrency(entry.currency);
  if (currency === "KRW") return true;
  const blob = `${entry.type ?? ""} ${entry.description ?? ""}`;
  if (/krw|₩|\bwon\b/i.test(blob)) return true;
  // Typical Encar stub: "Own damage 1,280,000 KRW · Third party 0 KRW"
  if (/own damage|third party/i.test(blob) && /[\d,]{5,}/.test(blob) && currency !== "USD") {
    return true;
  }
  if (/korean/i.test(blob)) return true;
  return false;
}

export function sanitizeInsuranceClaims<T extends InsuranceClaimLike>(
  claims: T[] | null | undefined,
  vehicleYear?: number | null,
  vehicleCountry?: string | null,
): T[] {
  const dropKorean = isNorthAmericanVehicleCountry(vehicleCountry);
  return dedupeInsuranceClaims(
    (claims ?? [])
      .filter(isMeaningfulInsuranceClaim)
      .filter((claim) => !(dropKorean && isKoreanMarketInsuranceClaim(claim)))
      .map((claim) => {
        const currency = normalizeAmountCurrency(claim.currency);
        const breakdownOpts = {
          // Korean insurance claims are KRW even when currency tag is missing.
          currency: currency === "USD" || currency === "EUR" ? currency : "KRW" as const,
        };
        const partCost = sanitizeCostBreakdownAmount(claim.partCost, breakdownOpts);
        const laborCost = sanitizeCostBreakdownAmount(claim.laborCost, breakdownOpts);
        const paintingCost = sanitizeCostBreakdownAmount(claim.paintingCost, breakdownOpts);
        const lossAmount =
          currency === "USD"
            ? claim.lossAmount
            : sanitizeKoreanRepairKrwAmount(claim.lossAmount ?? null, {
              partCost,
              laborCost,
              paintingCost,
            });
        const hasBreakdown = partCost != null || laborCost != null || paintingCost != null;
        const scrubbedDescription = sanitizeHistoryEventDescription(claim.description) ?? claim.description;
        return {
          ...claim,
          type: sanitizeHistoryEventTitle(claim.type) ?? claim.type,
          description: stripInsuranceCostBreakdownFromDescription(scrubbedDescription, {
            stripBreakdown: hasBreakdown,
            stripLossNarrative: lossAmount != null && Number(lossAmount) > 0,
          }),
          lossAmount,
          // Keep the claim; hide meaningless $0/$1 breakdown rows (₩181, ₩886, …).
          partCost,
          laborCost,
          paintingCost,
        };
      }),
    vehicleYear,
  );
}

export type MarketDataLike = {
  estimatedValue?: number | null;
  lastAuctionPrice?: number | null;
  lastAuctionDate?: string | null;
  currency?: string | null;
};

export function hasMeaningfulMarketData(
  data: MarketDataLike | null | undefined,
): boolean {
  if (!data) return false;
  if (data.estimatedValue != null && data.estimatedValue > 0) return true;
  if (data.lastAuctionPrice != null && data.lastAuctionPrice > 0) return true;
  return Boolean(cleanDisplayText(data.lastAuctionDate));
}

export function hasMileageData(
  odometer: number | null | undefined,
  mileageHistory: MileageHistoryLike[],
): boolean {
  return (odometer != null && odometer > 0) || mileageHistory.length > 0;
}

export function hasOwnershipData(
  ownerHistory: OwnerHistoryLike[],
  ownerCount: number | null | undefined,
): boolean {
  return ownerHistory.length > 0 || ownerCount != null;
}

/** Display-only owner count. A vehicle always has at least one owner, so missing or 0 shows as 1. */
export function displayOwnerCount(ownerCount: number | null | undefined): number {
  const n = ownerCount == null ? NaN : Number(ownerCount);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

export function hasSafetyData(
  isSalvage: boolean | null | undefined,
  isStolen: boolean | null | undefined,
): boolean {
  return isSalvage != null || isStolen != null;
}
