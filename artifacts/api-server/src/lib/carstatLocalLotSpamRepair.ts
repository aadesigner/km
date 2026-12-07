/**
 * One-shot repair for Carstat *local* catalog rows polluted by merging every
 * Copart/IAAI lot into photos / mileage / accidents (100–500 fake accidents).
 *
 * Never touches API-good rows: Carstat VHR, Carstat USA, GetCar.
 * Script-only — no boot auto-run.
 */
import { isKoreaVehicleCountry } from "@workspace/odometer-resolve";
import { repairCatalogMileageData } from "./mileageHistoryRepair.js";

/** Auction still-photo hosts that do not belong on Korean Encar galleries. */
const NA_AUCTION_PHOTO_RE = /iaai\.com|copart\.com|\/iaai\/|\/copart\//i;
const KR_LISTING_PHOTO_RE = /encar\.com|ci\.encar|autobell/i;

export const ACCIDENT_SPAM_COUNT_THRESHOLD = 15;
export const AUCTION_ACCIDENT_SPAM_THRESHOLD = 8;

export type LotSpamRepairStats = {
  accidentsBefore: number;
  accidentsAfter: number;
  auctionAccidentsDropped: number;
  accidentCountBefore: number | null;
  accidentCountAfter: number | null;
  photosBefore: number;
  photosAfter: number;
  naPhotosDropped: number;
  mileageChanged: boolean;
  reasons: string[];
};

export type LotSpamRepairResult = {
  changed: boolean;
  skippedProtected: boolean;
  eligible: boolean;
  data: Record<string, unknown>;
  stats: LotSpamRepairStats;
};

function asObj(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return raw as Record<string, unknown>;
}

function accidentType(row: unknown): string {
  const o = asObj(row);
  return String(o?.type ?? "").trim().toLowerCase();
}

function photoList(data: Record<string, unknown>, key: string): string[] {
  const arr = data[key];
  if (!Array.isArray(arr)) return [];
  return arr.filter((p): p is string => typeof p === "string" && p.trim().length > 0);
}

/**
 * Protected API sources — never rewrite these rows in the bulk job.
 * (VHR / USA / GetCar keep their own normalizers.)
 */
export function isProtectedApiVinReport(
  data: Record<string, unknown>,
  providerName?: string | null,
): boolean {
  const ds = data.dataSource;
  if (ds === "carstat_vhr" || ds === "carstat_usa" || ds === "getcarapi") return true;
  if (Array.isArray(data.vhrReports) && data.vhrReports.length > 0) return true;
  if (data.vhrReport && typeof data.vhrReport === "object" && !Array.isArray(data.vhrReport)) {
    return true;
  }
  if (data.pdfReport && typeof data.pdfReport === "object" && !Array.isArray(data.pdfReport)) {
    // Carstat USA HTML/PDF artifact rows
    const pdf = data.pdfReport as Record<string, unknown>;
    if (pdf.pdfUrl || pdf.htmlUrl) return true;
  }
  const p = String(providerName ?? "").trim().toLowerCase();
  if (!p) return false;
  if (p.includes("getcar")) return true;
  if (p.includes("vhr")) return true;
  if (/\busa\b/.test(p) || p.includes("carstat usa") || p.includes("carstat_usa")) return true;
  return false;
}

export function countAuctionAccidents(accidents: unknown): number {
  if (!Array.isArray(accidents)) return 0;
  let n = 0;
  for (const row of accidents) {
    if (accidentType(row) === "auction") n += 1;
  }
  return n;
}

/** Corruption signals from the all-lots merge bug — not present on healthy VHR/API rows. */
export function needsCarstatLocalLotSpamRepair(data: Record<string, unknown>): boolean {
  const accidents = Array.isArray(data.accidents) ? data.accidents : [];
  const auctionN = countAuctionAccidents(accidents);
  const countRaw = data.accidentCount;
  const countNum =
    countRaw != null && Number.isFinite(Number(countRaw)) ? Math.round(Number(countRaw)) : null;
  const effectiveCount = Math.max(accidents.length, countNum ?? 0);

  if (effectiveCount >= ACCIDENT_SPAM_COUNT_THRESHOLD) return true;
  if (auctionN >= AUCTION_ACCIDENT_SPAM_THRESHOLD) return true;

  const country = typeof data.country === "string" ? data.country : null;
  if (isKoreaVehicleCountry(country) && auctionN > 0) return true;

  // Scalar accidentCount wildly above real rows (admin/import typo or money amount).
  if (countNum != null && countNum >= ACCIDENT_SPAM_COUNT_THRESHOLD && countNum > accidents.length + 2) {
    return true;
  }

  // KR gallery mixed with Copart/IAAI stills while Encar photos exist.
  if (isKoreaVehicleCountry(country)) {
    const photos = photoList(data, "photos");
    const hasKr = photos.some((u) => KR_LISTING_PHOTO_RE.test(u));
    const hasNa = photos.some((u) => NA_AUCTION_PHOTO_RE.test(u));
    if (hasKr && hasNa) return true;
  }

  return false;
}

function stripNaAuctionPhotos(urls: string[]): { next: string[]; dropped: number } {
  const hasKr = urls.some((u) => KR_LISTING_PHOTO_RE.test(u));
  if (!hasKr) return { next: urls, dropped: 0 };
  const next = urls.filter((u) => !NA_AUCTION_PHOTO_RE.test(u));
  return { next, dropped: urls.length - next.length };
}

/**
 * Pure transform: drop auction-lot accident spam, realign accidentCount,
 * strip NA auction photos from KR galleries, and reuse mileage repair for KR.
 */
export function repairCarstatLocalLotSpamData(
  input: Record<string, unknown>,
  providerName?: string | null,
): LotSpamRepairResult {
  const stats: LotSpamRepairStats = {
    accidentsBefore: 0,
    accidentsAfter: 0,
    auctionAccidentsDropped: 0,
    accidentCountBefore: null,
    accidentCountAfter: null,
    photosBefore: 0,
    photosAfter: 0,
    naPhotosDropped: 0,
    mileageChanged: false,
    reasons: [],
  };

  if (isProtectedApiVinReport(input, providerName)) {
    return {
      changed: false,
      skippedProtected: true,
      eligible: false,
      data: input,
      stats,
    };
  }

  if (!needsCarstatLocalLotSpamRepair(input)) {
    return {
      changed: false,
      skippedProtected: false,
      eligible: false,
      data: input,
      stats,
    };
  }

  let data: Record<string, unknown> = { ...input };
  let changed = false;
  const country = typeof data.country === "string" ? data.country : null;
  const isKr = isKoreaVehicleCountry(country);

  const accidentsIn = Array.isArray(data.accidents) ? [...data.accidents] : [];
  stats.accidentsBefore = accidentsIn.length;
  const countBefore =
    data.accidentCount != null && Number.isFinite(Number(data.accidentCount))
      ? Math.round(Number(data.accidentCount))
      : null;
  stats.accidentCountBefore = countBefore;

  const auctionN = countAuctionAccidents(accidentsIn);
  const stripAllAuction =
    isKr
    || auctionN >= AUCTION_ACCIDENT_SPAM_THRESHOLD
    || Math.max(accidentsIn.length, countBefore ?? 0) >= ACCIDENT_SPAM_COUNT_THRESHOLD;

  let accidentsOut = accidentsIn;
  if (stripAllAuction && auctionN > 0) {
    accidentsOut = accidentsIn.filter((row) => accidentType(row) !== "auction");
    stats.auctionAccidentsDropped = accidentsIn.length - accidentsOut.length;
    if (stats.auctionAccidentsDropped > 0) {
      changed = true;
      stats.reasons.push("drop_auction_accidents");
    }
  }

  // Cap absurd scalar when array is short (money/typo as count).
  let accidentCountOut = accidentsOut.length;
  if (countBefore != null && countBefore > accidentsOut.length + 2 && countBefore >= ACCIDENT_SPAM_COUNT_THRESHOLD) {
    changed = true;
    stats.reasons.push("reset_accident_count");
  }
  if (accidentCountOut !== countBefore || accidentsOut !== accidentsIn) {
    data = {
      ...data,
      accidents: accidentsOut,
      accidentCount: accidentCountOut,
    };
    if (accidentsOut.length !== accidentsIn.length || accidentCountOut !== countBefore) {
      changed = true;
    }
  }
  stats.accidentsAfter = accidentsOut.length;
  stats.accidentCountAfter = accidentCountOut;

  // Photos: only drop NA auction stills when KR listing photos remain.
  const photos = photoList(data, "photos");
  const photosHd = photoList(data, "photosHd");
  stats.photosBefore = photos.length;
  if (isKr) {
    const stripped = stripNaAuctionPhotos(photos);
    const strippedHd = stripNaAuctionPhotos(photosHd);
    if (stripped.dropped > 0 || strippedHd.dropped > 0) {
      data = {
        ...data,
        photos: stripped.next,
        ...(photosHd.length > 0 ? { photosHd: strippedHd.next } : {}),
      };
      stats.naPhotosDropped = stripped.dropped + strippedHd.dropped;
      stats.photosAfter = stripped.next.length;
      changed = true;
      stats.reasons.push("drop_na_photos_on_kr");
    } else {
      stats.photosAfter = photos.length;
    }
  } else {
    stats.photosAfter = photos.length;
  }

  // Mileage: reuse existing KR NA-auction strip (safe; skips odometerLocked).
  const mileage = repairCatalogMileageData(data);
  if (mileage.changed && !mileage.skippedLocked) {
    data = mileage.data;
    stats.mileageChanged = true;
    changed = true;
    stats.reasons.push("repair_mileage");
  }

  return {
    changed,
    skippedProtected: false,
    eligible: true,
    data: changed ? data : input,
    stats,
  };
}
