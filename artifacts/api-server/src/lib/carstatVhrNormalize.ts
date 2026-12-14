/**
 * Map Carstat VHR schema_version 2 JSON into kmcheck NormalizedVinData.
 * UI uses our report sections (mileage / auctions / accidents / extras) — not provider HTML.
 */
import { decodeVin } from "@workspace/vin-decode";
import { inferAccidentSeverityFromLossAmount } from "@workspace/accident-severity";
import type { NormalizedVinData } from "./vinService.js";
import {
  isCarstatIllustrativeDemoPayload,
  resolveCarstatReportPhotos,
} from "./carstatDemoPhotos.js";
import { dedupeAccidents } from "./history-dedupe.js";
import {
  payloadContainsCyrillic,
  payloadContainsHangul,
  translateKoToEn,
  formatInspectionConclusionNotes,
  humanizeInspectionPartKey,
  isInspectionTaxonomyKey,
  translateNormalizedReportRuToEn,
  translateRuToEn,
  translateVhrJsonKoToEn,
  translateVhrJsonRuToEn,
} from "./carstatVhrRuTranslate.js";

/** KRW payout → minor/moderate/major for report accident cards (matches GetCar path). */
function severityFromKoreanLoss(amount: number | null | undefined): string | null {
  return inferAccidentSeverityFromLossAmount(amount, { amountCurrency: "KRW" });
}

function str(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t || null;
}

type OtherMediaItem = NonNullable<NormalizedVinData["otherMedia"]>[number];

function otherMediaKind(url: string, hint?: string | null): "image" | "document" {
  const blob = `${hint ?? ""} ${url}`.toLowerCase();
  if (/\.(pdf|docx?|xlsx?|pptx?|zip|rtf)(\?|#|$)/i.test(url)) return "document";
  if (/\b(pdf|document|attachment|scan|file)\b/.test(blob)) return "document";
  return "image";
}

function pushOtherMedia(
  list: OtherMediaItem[],
  url: string | null | undefined,
  opts?: {
    hdUrl?: string | null;
    label?: string | null;
    source?: string | null;
    kindHint?: string | null;
  },
): void {
  const u = str(url);
  if (!u) return;
  if (!/^https?:\/\//i.test(u) && !u.startsWith("/")) return;
  if (list.some((x) => x.url === u || x.hdUrl === u)) return;
  const hd = str(opts?.hdUrl);
  list.push({
    url: u,
    hdUrl: hd && hd !== u ? hd : null,
    kind: otherMediaKind(u, opts?.kindHint ?? opts?.label ?? opts?.source),
    label: opts?.label ?? null,
    source: opts?.source ?? null,
  });
}

/** Resolve a public media URL from a Carstat media/file row (never local_path). */
function mediaEntryPublicUrl(entry: unknown): {
  url: string | null;
  hdUrl: string | null;
  label: string | null;
  typeHint: string | null;
} {
  if (typeof entry === "string") {
    return { url: str(entry), hdUrl: null, label: null, typeHint: null };
  }
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    return { url: null, hdUrl: null, label: null, typeHint: null };
  }
  const row = entry as Record<string, unknown>;
  // Carstat inspection/history media uses `external_url` (public CDN).
  // `local_path` / `server_id` are not browser-reachable — never invent URLs from them.
  const url =
    str(row.external_url)
    ?? str(row.image)
    ?? str(row.url)
    ?? str(row.src)
    ?? str(row.href)
    ?? str(row.thumbnail_url)
    ?? str(row.original_url)
    ?? str(row.hd_url)
    ?? str(row.file_url)
    ?? str(row.pdf_url);
  const hd =
    str(row.hd_url)
    ?? str(row.original_url)
    ?? str(row.file_url);
  const label =
    str(row.label)
    ?? str(row.title)
    ?? str(row.original_name)
    ?? str(row.name)
    ?? str(row.filename)
    ?? str(row.description)
    ?? str(row.type_key)
    ?? str(row.type)
    ?? null;
  const typeHint =
    str(row.kind)
    ?? str(row.type_key)
    ?? str(row.type)
    ?? str(row.extension)
    ?? str(row.mime_type)
    ?? str(row.content_type);
  return { url, hdUrl: hd && hd !== url ? hd : null, label, typeHint };
}

/** Collect media/documents/attachments/files arrays from one object (inspection / insurance). */
function collectOtherMediaFromRecord(
  list: OtherMediaItem[],
  record: Record<string, unknown> | null | undefined,
  source: string,
): void {
  if (!record) return;
  const bags: Array<{ key: string; kindHint?: string }> = [
    { key: "media" },
    { key: "images" },
    { key: "photos" },
    { key: "documents", kindHint: "document" },
    { key: "attachments", kindHint: "document" },
    { key: "files", kindHint: "document" },
  ];
  for (const bag of bags) {
    const raw = record[bag.key];
    if (!Array.isArray(raw)) continue;
    for (const entry of raw) {
      const { url, hdUrl, label, typeHint } = mediaEntryPublicUrl(entry);
      pushOtherMedia(list, url, {
        hdUrl,
        label,
        source,
        kindHint: bag.kindHint ?? typeHint,
      });
    }
  }
}

/**
 * Inspection car photos → main gallery; PDFs/docs → otherMedia only.
 * (Users expect inspection vehicle photos in the hero, not buried under “other”.)
 */
function collectInspectionPhotosAndDocs(
  photos: string[],
  photosHd: string[],
  otherMedia: OtherMediaItem[],
  record: Record<string, unknown> | null | undefined,
): void {
  if (!record) return;
  const imageBags = ["media", "images", "photos"] as const;
  const docBags = ["documents", "attachments", "files"] as const;

  for (const key of imageBags) {
    const raw = record[key];
    if (!Array.isArray(raw)) continue;
    for (const entry of raw) {
      const { url, hdUrl, label, typeHint } = mediaEntryPublicUrl(entry);
      if (!url) continue;
      if (otherMediaKind(url, typeHint ?? label) === "document") {
        pushOtherMedia(otherMedia, url, {
          hdUrl,
          label,
          source: "inspection",
          kindHint: typeHint ?? "document",
        });
        continue;
      }
      if (!photos.includes(url)) photos.push(url);
      const hd = hdUrl && hdUrl !== url ? hdUrl : url;
      if (!photosHd.includes(hd)) photosHd.push(hd);
    }
  }

  for (const key of docBags) {
    const raw = record[key];
    if (!Array.isArray(raw)) continue;
    for (const entry of raw) {
      const { url, hdUrl, label, typeHint } = mediaEntryPublicUrl(entry);
      pushOtherMedia(otherMedia, url, {
        hdUrl,
        label,
        source: "inspection",
        kindHint: typeHint ?? "document",
      });
    }
  }
}

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim()) {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Parse "20,950.00 EUR", "93 000", "744~ 1 031" fragments into a finite number. */
function parseMoneyish(v: unknown): number | null {
  const direct = num(v);
  if (direct != null) return direct;
  const s = str(v);
  if (!s) return null;
  const cleaned = s
    .replace(/[^\d.,~\-\s]/g, " ")
    .replace(/\s+/g, "")
    .replace(/,/g, "");
  const first = cleaned.match(/-?\d+(?:\.\d+)?/);
  if (!first) return null;
  const n = Number(first[0]);
  return Number.isFinite(n) ? n : null;
}

function averageNums(vals: number[]): number | null {
  const good = vals.filter((n) => Number.isFinite(n) && n > 0);
  if (!good.length) return null;
  return Math.round(good.reduce((a, b) => a + b, 0) / good.length);
}

function currencyFromText(raw: unknown): string | null {
  const s = str(raw);
  if (!s) return null;
  if (/\bKRW\b|₩|\bWON\b/i.test(s)) return "KRW";
  if (/\bEUR\b|€/i.test(s)) return "EUR";
  if (/\bGBP\b|£/i.test(s)) return "GBP";
  if (/\bUSD\b|\bUS\$/i.test(s)) return "USD";
  return null;
}

/**
 * Used-car USD/EUR/GBP amounts at Korean-won scale (≥ 1M) are almost always
 * mislabeled KRW (e.g. 41,500,000 EUR for a normal car). Relabel, don't trust.
 */
function sanitizeMoney(
  value: number,
  currency: string,
): { value: number; currency: string } {
  const c = (currency || "USD").toUpperCase();
  if ((c === "USD" || c === "EUR" || c === "GBP") && value >= 1_000_000) {
    return { value, currency: "KRW" };
  }
  return { value, currency: c };
}

function resolveListingCurrency(
  item: Record<string, unknown>,
  srcData: Record<string, unknown> | null,
  marketplaceRaw: string | null,
): string {
  const explicit =
    currencyFromText(srcData?.currency)
    ?? currencyFromText(item.currency);
  if (explicit) return explicit;
  if (marketplaceRaw && /encar/i.test(marketplaceRaw)) return "KRW";
  if (marketplaceRaw && /copart|iaai/i.test(marketplaceRaw)) return "USD";
  return "USD";
}

/** Sale/list prices from history only — not buy-now aspirational asks. */
function salePricesFromHistory(
  hist: unknown,
  fallbackCurrency: string,
): Array<{ value: number; currency: string; date: string | null }> {
  if (!Array.isArray(hist)) return [];
  const out: Array<{ value: number; currency: string; date: string | null }> = [];
  for (const row of hist) {
    if (!row || typeof row !== "object" || Array.isArray(row)) continue;
    const o = row as Record<string, unknown>;
    const rawPrice =
      o.price
      ?? o.final_bid
      ?? o.auction_final_bid
      ?? o.extern_final_bid
      ?? o.price_with_tax;
    const value = parseMoneyish(rawPrice);
    if (value == null || value <= 0) continue;
    const rowCurrency =
      currencyFromText(rawPrice)
      ?? currencyFromText(o.currency)
      ?? fallbackCurrency;
    const money = sanitizeMoney(value, rowCurrency);
    out.push({
      value: money.value,
      currency: money.currency,
      date: dateOnly(o.date ?? o.sale_date ?? o.created_at),
    });
  }
  return out;
}

/**
 * Korean insurance market range is often in 만원 (×10,000 KRW), e.g. "744~ 1 031".
 * Large absolute KRW ranges are kept as-is.
 */
function parseKoreanPriceRange(raw: unknown): {
  low: number;
  high: number;
  avg: number;
  display: string;
} | null {
  const s = str(raw);
  if (!s) return null;
  const parts = s.split(/~|–|—|-/).map((p) => p.trim()).filter(Boolean);
  const nums = parts.map((p) => parseMoneyish(p)).filter((n): n is number => n != null && n > 0);
  if (!nums.length) return null;
  const low = Math.min(...nums);
  const high = Math.max(...nums);
  const looksLikeManwon = high < 100_000;
  const scale = looksLikeManwon ? 10_000 : 1;
  const scaledLow = Math.round(low * scale);
  const scaledHigh = Math.round(high * scale);
  return {
    low: scaledLow,
    high: scaledHigh,
    avg: Math.round((scaledLow + scaledHigh) / 2),
    display: s,
  };
}

/** First registration year must sit within ±1 of model year (KR re-regs often mislabeled). */
function isPlausibleFirstRegistrationDate(
  date: string | null | undefined,
  vehicleYear?: number | null,
): boolean {
  if (vehicleYear == null || vehicleYear < 1980 || vehicleYear > 2100) return true;
  if (!date || date.length < 4) return false;
  const y = Number(date.slice(0, 4));
  if (!Number.isFinite(y)) return false;
  return y >= vehicleYear - 1 && y <= vehicleYear + 1;
}

/** True when text is only a calendar date (no defect narrative). */
function isDateOnlyProviderText(value: string | null | undefined): boolean {
  if (!value?.trim()) return false;
  const trimmed = value.replace(/\n/g, " ").trim();
  if (/^\d{4}([-/]\d{1,2}([-/]\d{1,2})?)?$/.test(trimmed)) return true;
  if (/^\d{1,2}[./-]\d{1,2}[./-]\d{4}$/.test(trimmed)) return true;
  if (/^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2},?\s*\d{4}$/i.test(trimmed)) {
    return true;
  }
  if (/^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{4}$/i.test(trimmed)) {
    return true;
  }
  if (/^\d{4}\s*년\s*\d{1,2}\s*월(\s*\d{1,2}\s*일)?\s*$/.test(trimmed)) return true;
  return false;
}

/** Status / empty tokens that must not become a recall Description. */
function isRecallStatusToken(value: string | null | undefined): boolean {
  if (!value?.trim()) return true;
  return /^(done|none|unknown|ok|n\/a|na|-|recorded|completed|success)$/i.test(value.trim());
}

/** Prefer real defect text; never echo the campaign date or API status as Description. */
function meaningfulRecallDescription(
  ...candidates: Array<string | null | undefined>
): string | null {
  for (const raw of candidates) {
    const text = str(raw);
    if (!text) continue;
    if (isDateOnlyProviderText(text)) continue;
    if (isRecallStatusToken(text)) continue;
    return text;
  }
  return null;
}

function dateOnly(raw: unknown): string | null {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    // Unix seconds or milliseconds
    const ms = raw < 1e12 ? raw * 1000 : raw;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime()) && d.getUTCFullYear() >= 1980 && d.getUTCFullYear() <= 2100) {
      return d.toISOString().slice(0, 10);
    }
  }
  const s = str(raw);
  if (!s) return null;
  // Bare numeric codes (part ids) are not dates — "101700" must not become a year.
  if (/^\d+$/.test(s.trim()) && !/^\d{8}$/.test(s.trim()) && !/^\d{10,13}$/.test(s.trim())) {
    return null;
  }
  // ISO / KR dotted / slash year-first: 2024-02-01, 2024.02.01, 2024/02/01
  const ymd = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (ymd) {
    const y = Number(ymd[1]);
    const m = Number(ymd[2]);
    const day = Number(ymd[3]);
    if (y >= 1980 && y <= 2100 && m >= 1 && m <= 12 && day >= 1 && day <= 31) {
      return `${ymd[1]}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
    return null;
  }
  // Compact YYYYMMDD (common in KR insurance payloads)
  const compact = s.trim().match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compact) {
    const y = Number(compact[1]);
    const m = Number(compact[2]);
    const day = Number(compact[3]);
    if (y >= 1980 && y <= 2100 && m >= 1 && m <= 12 && day >= 1 && day <= 31) {
      return `${compact[1]}-${compact[2]}-${compact[3]}`;
    }
    return null;
  }
  // Hangul: 2024년 2월 1일 / 2024년02월01일
  const hangul = s.match(/(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일?/);
  if (hangul) {
    const y = Number(hangul[1]);
    const m = Number(hangul[2]);
    const day = Number(hangul[3]);
    if (y >= 1980 && y <= 2100 && m >= 1 && m <= 12 && day >= 1 && day <= 31) {
      return `${hangul[1]}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  // "2026-10-24T12:00:00Z" already handled; also "24 Oct 2026" / "Oct 24, 2026"
  if (/[A-Za-z]/.test(s) || /^\d{1,2}[./]\d{1,2}[./]\d{2,4}$/.test(s)) {
    const parsed = Date.parse(s);
    if (Number.isFinite(parsed)) {
      const d = new Date(parsed);
      if (d.getUTCFullYear() >= 1980 && d.getUTCFullYear() <= 2100) {
        return d.toISOString().slice(0, 10);
      }
    }
  }
  return null;
}

function parseKmish(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  const s = str(v);
  if (!s) return null;
  // Prefer an explicit km token so "13,300,000 KRW" / "13300 / 2024" cannot become odo.
  const kmToken = s.match(/(\d[\d\s.,]*)\s*(?:km|킬로)/i);
  if (kmToken?.[1]) {
    const n = Number(kmToken[1].replace(/[^\d]/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  if (/krw|₩|won\b|\$|usd|eur|€/i.test(s)) return null;
  const cleaned = s.replace(/[^\d]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/**
 * Drop KRW-scale / impossible odometer values (listing prices often land in odo fields as
 * 8–9 digit integers like 13_300_000 → chart axis "13.3M km" / "13300k").
 */
function plausibleOdometerKm(km: number | null | undefined): number | null {
  if (km == null || !Number.isFinite(km) || km < 0) return null;
  if (km === 0) return 0;
  // Real passenger-car odo almost never reaches 1M km; KRW asks commonly do.
  if (km >= 1_000_000) return null;
  return km;
}

function localizedText(v: unknown, lang = "en"): string | null {
  if (typeof v === "string") return str(v);
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  return str(o[lang]) ?? str(o.en) ?? str(Object.values(o).find((x) => typeof x === "string") as string | undefined);
}

/** Parse "2018 Honda CR-V EX AWD" → year/make/model/trim. */
export function parseVehicleTitle(title: string | null | undefined): {
  year: number | null;
  make: string | null;
  model: string | null;
  trim: string | null;
} {
  if (!title?.trim()) return { year: null, make: null, model: null, trim: null };
  const parts = title.trim().split(/\s+/);
  let year: number | null = null;
  if (/^\d{4}$/.test(parts[0] ?? "")) {
    year = Number(parts.shift());
  }
  const make = parts[0] ?? null;
  const model = parts[1] ?? null;
  const trim = parts.length > 2 ? parts.slice(2).join(" ") : null;
  return { year, make, model, trim };
}

const BODY_TYPE: Record<number, string> = {
  1: "Sedan",
  2: "Hatchback",
  3: "Wagon",
  4: "Coupe",
  5: "SUV",
  6: "Pickup",
  7: "Van",
  8: "Convertible",
  9: "Minivan",
  10: "Crossover",
};

const FUEL: Record<number, string> = {
  1: "Gasoline",
  2: "Diesel",
  3: "Hybrid",
  4: "Gasoline",
  5: "Electric",
  6: "LPG",
  7: "CNG",
  8: "Plug-in Hybrid",
};

const TRANSMISSION: Record<number, string> = {
  1: "Automatic",
  2: "Manual",
  3: "CVT",
  4: "DCT",
  5: "Automated Manual",
};

/**
 * Copart/IAAI-style damage type ids used by Carstat VHR listings.
 * Prefer explicit *_label / name fields when present; never show "Damage 1".
 */
const AUCTION_DAMAGE: Record<number, string> = {
  1: "Front End",
  2: "Rear End",
  3: "Side",
  4: "All Over",
  5: "Vandalism",
  6: "Minor Dent/Scratches",
  7: "Rollover",
  8: "Burn",
  9: "Hail",
  10: "Mechanical",
  11: "Water/Flood",
  12: "Undercarriage",
  13: "Frame Damage",
  14: "Suspension",
  15: "Electrical",
  16: "Normal Wear",
  17: "Cosmetic",
};

function mapEnum(table: Record<number, string>, code: unknown): string | null {
  const n = num(code);
  if (n == null) return str(code);
  return table[n] ?? `Code ${n}`;
}

function titleCaseLabel(raw: string | null): string | null {
  if (!raw) return null;
  return raw
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Carstat inspection rows often ship map meta as the description:
 * "Marked in abnormal body parts section · Body map position 31: Replaced"
 * Keep "Front fender: Replaced" — drop the body-map crumbs.
 */
export function simplifyInspectionAccidentDescription(
  part: string | null | undefined,
  rawDesc: string | null | undefined,
): string {
  const partLabel = (part ?? "").trim();
  let desc = (rawDesc ?? "").trim();
  desc = desc
    .replace(/Marked in abnormal body parts? section\s*[·•|,:\-]?\s*/gi, "")
    .replace(/Body map positions?\s*\d+\s*:?\s*/gi, "")
    .replace(/^\s*[·•|,:\-]\s*/g, "")
    .replace(/\s*[·•]\s*/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  const actionMatch = desc.match(
    /\b(Repaired or welded|Replaced|Repaired|Repainted|Welded|Removed|Damaged)\b/i,
  );
  let action = (actionMatch?.[1] ?? desc).trim();
  if (actionMatch?.[1]) {
    action = action.replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\s+Or\s+/g, " or ");
  }
  if (partLabel && action) return `${partLabel}: ${action}`;
  return partLabel || action || "Inspection finding";
}

function prettyMarketplace(raw: string | null): string | null {
  if (!raw) return null;
  const host = raw.replace(/^https?:\/\//i, "").replace(/^www\./i, "").split("/")[0] ?? raw;
  const key = host.toLowerCase();
  if (key.includes("copart")) return "Copart";
  if (key.includes("iaai") || key.includes("insuranceauction")) return "IAAI";
  if (key.includes("encar")) return "Encar";
  if (key.includes("manheim")) return "Manheim";
  return titleCaseLabel(host.replace(/\.com$/i, "")) ?? host;
}

/** Copart / IAAI are salvage-auction marketplaces — treat presence as salvage by default. */
function isNaSalvageAuctionMarketplace(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return /copart|iaai|insuranceauction/i.test(raw);
}

/** Auction / classifieds sites — never treat their stub service_history as workshop visits. */
function isAuctionOrClassifiedMarketplace(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return /copart|iaai|insuranceauction|encar|manheim|autobell|european|marketplace|auction|mobile\.de|autoscout|leboncoin/i
    .test(raw);
}

/**
 * Carstat Archive Alpha playground labels that are not real sale houses.
 * "US auction" is kept — it carries usable NA price/odo/damage; Euro 6 / fake
 * service stubs on that row are stripped separately.
 * EU/KR generic marketplace rows are skipped (mashup fiction on demos).
 */
function isPlaygroundGenericMarketplace(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const key = raw.trim().toLowerCase().replace(/\s+/g, " ");
  return /^(european(\s+vehicle)?\s*marketplace|korean\s*marketplace|listing)$/i.test(key);
}

/** Sale markets outside NA — drop on US/Canada-origin VINs (no EU/KR/CN mashups). */
function isNonNorthAmericanSaleMarket(
  marketplace: string | null | undefined,
  listingCountry: string | null | undefined,
  currency: string | null | undefined,
): boolean {
  const market = `${marketplace ?? ""}`;
  const country = `${listingCountry ?? ""}`;
  const cur = `${currency ?? ""}`.toUpperCase();
  if (cur === "KRW" || cur === "JPY" || cur === "CNY" || cur === "AED") return true;
  if (/encar|korean\s*marketplace|autobell/i.test(market)) return true;
  if (/korea|\bKR\b/i.test(country)) return true;
  if (isEuropeanListingMarket(market, country)) return true;
  if (/china|\bCN\b|japan|\bJP\b|uae|united\s*arab/i.test(country)) return true;
  return false;
}

function isEuropeanListingMarket(
  marketplace: string | null | undefined,
  listingCountry: string | null | undefined,
): boolean {
  const blob = `${marketplace ?? ""} ${listingCountry ?? ""}`;
  return /european|germany|deutschland|\bde\b|france|\bfr\b|italy|\bit\b|spain|\bes\b|poland|netherlands|belgium|austria|switzerland|sweden|norway|denmark|finland|united\s*kingdom|\buk\b|england|mobile\.de|autoscout/i
    .test(blob);
}

function isNorthAmericanCountry(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return /united\s*states|\busa?\b|canada|mexico|\bus\b|\bca\b|\bmx\b/i.test(raw);
}

function isEuroEmissionValue(raw: unknown): boolean {
  return /euro\s*\d/i.test(String(raw ?? ""));
}

/** Carstat VHR listing country_id → ISO (observed on playground + live checks). */
const CARSTAT_COUNTRY_ID: Record<number, string> = {
  1: "US",
  122: "KR",
};

function mapCarstatCountryId(raw: unknown): string | null {
  const n = num(raw);
  if (n == null) return null;
  return CARSTAT_COUNTRY_ID[n] ?? null;
}

function inferListingCountry(item: Record<string, unknown>, marketplaceRaw: string | null, currency: string): string | null {
  return (
    str(item.country_iso)
    ?? mapCarstatCountryId(item.country_id)
    ?? (currency.toUpperCase() === "KRW" ? "KR" : null)
    ?? (currency.toUpperCase() === "USD" && marketplaceRaw && /copart|iaai/i.test(marketplaceRaw) ? "US" : null)
    ?? (marketplaceRaw && /encar/i.test(marketplaceRaw) ? "KR" : null)
  );
}

const US_STATE_ABBR_RE =
  /\b(A[LKZR]|C[AOT]|D[EC]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEHINOST]|N[CDEHJMVY]|O[HKR]|P[AWR]|RI|S[CD]|T[NX]|UT|V[AIT]|W[AIVY])\b/i;
const NON_US_COUNTRY_RE =
  /\b(germany|deutschland|de|south\s*korea|korea|kr|japan|jp|france|fr|italy|it|spain|es|poland|pl|netherlands|nl|belgium|be|austria|at|switzerland|ch|sweden|se|norway|no|denmark|dk|finland|fi|united\s*kingdom|england|uk|gb|china|cn|taiwan|tw|australia|au)\b/i;
const US_CITY_RE =
  /\b(houston|dallas|austin|los\s*angeles|new\s*york|chicago|miami|atlanta|seattle|phoenix|denver|boston|detroit)\b/i;

function scrubDemoPlace(value: string | null): string | null {
  if (!value) return null;
  const cleaned = value
    .replace(/\bdemo\s*region\b/gi, "")
    .replace(/\bdemo\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[,;\s]+|[,;\s]+$/g, "")
    .trim();
  return cleaned || null;
}

/** Prefer marketplace country over US city mashups on European/KR listings (and vice versa). */
function sanitizeListingPlace(
  city: string | null,
  state: string | null,
  country: string | null,
  marketplace: string | null,
): { city: string | null; state: string | null; country: string | null } {
  let nextCity = scrubDemoPlace(city);
  let nextState = scrubDemoPlace(state);
  let nextCountry = country?.trim() || null;
  const placeBlob = `${nextCity ?? ""} ${nextState ?? ""}`;
  const usLooking = US_STATE_ABBR_RE.test(placeBlob) || US_CITY_RE.test(placeBlob);
  const nonUsCountry = nextCountry ? NON_US_COUNTRY_RE.test(nextCountry) : false;
  const market = (marketplace ?? "").toLowerCase();
  const usAuction = /copart|iaai/.test(market);
  const nonUsMarketplace = /encar|european|korea|autobell|mobile\.de|autoscout/.test(market);

  if (usLooking && nonUsCountry) {
    if (usAuction) {
      nextCountry = "USA";
    } else if (nonUsMarketplace || nonUsCountry) {
      nextCity = null;
      nextState = null;
    }
  }
  return { city: nextCity, state: nextState, country: nextCountry };
}

function resolveAuctionDamage(
  item: Record<string, unknown>,
  which: "primary" | "secondary",
): string | null {
  if (which === "primary") {
    const labeled =
      localizedText(item.main_damage_label)
      ?? localizedText(item.primary_damage_label)
      ?? localizedText(item.damage_label)
      ?? str(item.main_damage_name)
      ?? str(item.primary_damage_name)
      ?? (typeof item.main_damage === "string" ? str(item.main_damage) : null);
    if (labeled) return labeled;
    const nested = item.damage;
    if (nested && typeof nested === "object" && !Array.isArray(nested)) {
      const o = nested as Record<string, unknown>;
      const main = o.main ?? o.primary;
      if (typeof main === "string") return str(main);
      if (main && typeof main === "object" && !Array.isArray(main)) {
        return str((main as Record<string, unknown>).name)
          ?? localizedText((main as Record<string, unknown>).label);
      }
    }
    const id = num(item.main_damage_id ?? item.primary_damage_id ?? item.damage);
    if (id != null) return AUCTION_DAMAGE[id] ?? null;
    return null;
  }

  const labeled =
    localizedText(item.second_damage_label)
    ?? localizedText(item.secondary_damage_label)
    ?? str(item.second_damage_name)
    ?? str(item.secondary_damage_name)
    ?? (typeof item.second_damage === "string" ? str(item.second_damage) : null)
    ?? (typeof item.secondary_damage === "string" ? str(item.secondary_damage) : null);
  if (labeled) return labeled;
  const nested = item.damage;
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    const o = nested as Record<string, unknown>;
    const second = o.second ?? o.secondary;
    if (typeof second === "string") return str(second);
    if (second && typeof second === "object" && !Array.isArray(second)) {
      return str((second as Record<string, unknown>).name)
        ?? localizedText((second as Record<string, unknown>).label);
    }
  }
  const id = num(item.second_damage_id ?? item.secondary_damage_id ?? item.second_damage);
  if (id != null) return AUCTION_DAMAGE[id] ?? null;
  return null;
}

function pushExtra(
  extras: NonNullable<NormalizedVinData["vehicleExtras"]>,
  key: string,
  label: string,
  value: unknown,
  observedAt: string | null = null,
): void {
  if (value == null || value === "") return;
  const raw = typeof value === "boolean" ? (value ? "Yes" : "No") : String(value).trim();
  if (!raw) return;
  // Same KO/RU + glue cleanup as inspection conclusions (leak lists, mixed Hangul, etc.).
  const text = formatInspectionConclusionNotes(raw);
  const labelEn = formatInspectionConclusionNotes(label);
  if (extras.some((e) => e.key === key && e.value === text)) return;
  extras.push({ key, label: labelEn, value: text, observedAt });
}

type RepairPartCategory = "paint" | "repair" | "replace" | "sheet_metal";

function repairPartCategoryFromIssueTypes(
  issueTypes: Array<string | null>,
  description?: string | null,
): RepairPartCategory {
  const blob = [...issueTypes, description ?? ""].filter(Boolean).join(" ").toLowerCase();
  if (/sheet\s*metal|판금/.test(blob)) return "sheet_metal";
  if (/replac|교환|교체/.test(blob)) return "replace";
  if (/paint|도색|도장|painted/.test(blob)) return "paint";
  return "repair";
}

/** Humanize inspection/insurance part labels for the body diagram. */
function normalizeRepairPartName(raw: string): string {
  return humanizeInspectionPartKey(raw);
}

/** Skip pure numeric part codes (UI would mis-read them as dates). */
function isNumericPartCode(raw: string): boolean {
  return /^\d{3,}$/.test(raw.trim());
}

/** Merge part names into kr_parts_* without duplicating (insurance + inspection + history). */
function pushRepairPartExtra(
  extras: NonNullable<NormalizedVinData["vehicleExtras"]>,
  category: RepairPartCategory,
  partName: string,
  observedAt: string | null = null,
): void {
  if (isNumericPartCode(partName)) return;
  const part = normalizeRepairPartName(partName);
  if (!part || part.length < 2 || isNumericPartCode(part)) return;
  const key = `kr_parts_${category}`;
  const label = `Repair parts · ${titleCaseLabel(category) ?? category}`;
  const partKey = part.toLowerCase();
  const existing = extras.find((e) => e.key === key);
  if (existing) {
    const parts = String(existing.value ?? "")
      .split(/\s*;\s*/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.some((p) => p.toLowerCase() === partKey)) return;
    parts.push(part);
    existing.value = parts.join("; ");
    if (observedAt && !existing.observedAt) existing.observedAt = observedAt;
    return;
  }
  extras.push({ key, label, value: part, observedAt });
}

const BODY_PANEL_NAME_RE =
  /bumper|fender|door|hood|bonnet|trunk|tailgate|grille|quarter|sill|roof|panel|mirror|lamp|light|lid|spoiler|rocker|pillar|wheel\s*arch|radiator|support/;

function isInspectionBodyDamageItem(row: Record<string, unknown>): boolean {
  const mapId = str(row.visual_map_id)?.toLowerCase() ?? "";
  const block = str(row.block_key)?.toLowerCase() ?? "";
  const partKey = str(row.part_key)?.toLowerCase() ?? "";
  const partLabel = str(row.part_label)?.toLowerCase() ?? "";
  const issueTypes = Array.isArray(row.issue_type_keys)
    ? row.issue_type_keys.map((x) => str(x)).filter(Boolean)
    : [];
  if (mapId === "body_map" || mapId.includes("body")) return true;
  if (block === "exterior" && issueTypes.some((t) => /repair|replac|paint|accident|weld/i.test(t ?? ""))) {
    return true;
  }
  if (/^(body_|front_|rear_|left_|right_)/.test(partKey)) return true;
  if (BODY_PANEL_NAME_RE.test(partKey) || BODY_PANEL_NAME_RE.test(partLabel)) return true;
  if (issueTypes.some((t) => /accident|paint|replac|repair|weld|sheet/i.test(t ?? "")) && BODY_PANEL_NAME_RE.test(`${partKey} ${partLabel}`)) {
    return true;
  }
  return false;
}

/** Korean/EN “none / absent” markers — must never become accident rows. */
function isAbsentFinding(raw: unknown): boolean {
  const s = str(raw)?.toLowerCase();
  if (!s) return false;
  return /^(없음|무|none|n\/a|na|absent|not\s*present|no|false|0)$/i.test(s)
    || /없음|완전\s*무사고|무사고|not\s*present|no\s*(accident|history|record)/i.test(s);
}

/** Inspection “no accident / 완전무사고” extras — drop when real accidents[] exist. */
function isContradictoryNoAccidentExtra(extra: {
  key?: string | null;
  label?: string | null;
  value?: string | null;
}): boolean {
  const blob = `${extra.key ?? ""} ${extra.label ?? ""} ${extra.value ?? ""}`.toLowerCase();
  if (!/accident|무사고|사고/.test(blob)) return false;
  return (
    /no[_\s-]*accident|accident[_\s-]*history|no_accident_history|inspection\s*accident\s*status|완전\s*무사고|무사고/.test(
      blob,
    )
    && /none|clear|ok|없음|무사고|not\s*recorded|no\s*accident|absent|pass/i.test(
      `${extra.value ?? ""} ${extra.key ?? ""} ${extra.label ?? ""}`,
    )
  );
}

function isPresentFinding(raw: unknown): boolean {
  const s = str(raw)?.toLowerCase();
  if (!s) return false;
  return /^(있음|유|yes|present|true|1)$/i.test(s) || /있음|recorded|found/i.test(s);
}

/** Only real positive findings become accidents — never “ok / 없음”. */
function isActionableClaim(claim: Record<string, unknown>): boolean {
  const result = str(claim.result_key)?.toLowerCase();
  if (result === "ok" || result === "pass" || result === "not_present" || result === "clear") return false;
  if (isAbsentFinding(claim.description) || isAbsentFinding(claim.source_label)) return false;
  if (result === "issue" || result === "fail" || result === "present") return true;
  if (isPresentFinding(claim.description)) return true;
  // Legacy playground rows without result_key but with a concrete repair note.
  if (!result && str(claim.description) && !isAbsentFinding(claim.description)) return true;
  return false;
}

function detailsFromPairs(
  rows: Array<{ label: string; value: string }>,
): Array<{ label: string; value: string }> {
  return rows.filter((r) => r.label && r.value);
}

/** Carstat KR claim column type codes → report claim type slugs. */
function mapKoreanClaimType(raw: unknown): string {
  const code = str(raw) ?? String(raw ?? "");
  if (code === "1") return "insurance_own_damage";
  if (code === "2") return "insurance_third_party_own_damage";
  if (code === "3") return "insurance_third_party";
  return "Insurance claim";
}

/** Human labels for VHR source-5 history event / check field keys. */
const HISTORY_FIELD_LABELS: Record<string, string> = {
  amount: "Claim count",
  component: "Components",
  insurance_amount: "Insurance payout",
  insurance_money: "Insurance payout involved",
  painting: "Paint work",
  repair_estimate_amount: "Repair estimate amount",
  reserve_amount: "Reserve amount",
  repair_estimate: "Repair estimate",
  wage: "Labor",
  usage: "Usage",
  seq: "Owner #",
  type: "Event type",
  body: "Body type",
  owner_count: "Owners",
  has_rent_use_record: "Rental use record",
  accident_count: "Accident records",
  has_leakage: "Leakage recorded",
  flood_history: "Water / flood damage",
  total_loss_history: "Total loss",
  rental_use_history: "Rental",
  business_use_history: "Business",
  government_use_history: "Government",
  special_usage_history: "Special usage",
  special_use_history: "Special usage",
};

const HISTORY_EVENT_TITLES: Record<string, string> = {
  owner_change: "Owner change",
  transfer_of_ownership: "Transfer of Ownership",
  first_registration: "First registration",
  registration_change: "Registration change",
  number_change: "Plate / registration change",
  inspection: "Inspection",
  statutory_inspection: "Statutory inspection",
  other_car_accident_list: "Other vehicle accident",
  my_car_accident_list: "Own vehicle accident",
  my_car_current_owner_accident_list: "Accident under current owner",
  accident: "Accident",
  insurance: "Insurance event",
};

const HISTORY_DETAIL_SKIP_KEYS = new Set([
  "source_label",
  "source_code",
  "id",
  "type_key",
  "evidence_type_key",
  "verification_key",
  "date_precision_key",
]);

/** Auction / marketplace fields that must never appear on Korean registry rows. */
const HISTORY_DETAIL_AUCTION_SKIP_KEYS = new Set([
  "bids_count",
  "bid_count",
  "bids",
  "bid",
  "opening_bid",
  "buy_now",
  "buy_now_price",
  "lot",
  "lot_number",
  "lot_id",
  "auction_id",
  "auction_name",
  "auction_at",
  "final_price",
  "sale_price",
  "marketplace",
]);

function normalizeHistoryEventKey(raw: string | null | undefined): string {
  return (raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s*\+\s*/g, "+")
    .replace(/[\s-]+/g, "_");
}

function mapHistoryEventKey(key: string): string | null {
  if (!key) return null;
  if (key.includes("+")) {
    const parts = key.split("+").map((p) => p.trim()).filter(Boolean);
    const titles = parts.map((p) => HISTORY_EVENT_TITLES[p] ?? null).filter((t): t is string => !!t);
    if (titles.length) return [...new Set(titles)].join(" + ");
    return null;
  }
  return HISTORY_EVENT_TITLES[key] ?? null;
}

function isGenericHistoryDetailLabel(raw: string | null | undefined): boolean {
  const key = normalizeHistoryEventKey(raw);
  return !key || /^detail(_?\d+)?$/.test(key) || key === "value" || key === "value_text";
}

function humanizeHistoryFieldLabel(raw: string | null | undefined): string | null {
  const key = normalizeHistoryEventKey(raw);
  if (!key || isGenericHistoryDetailLabel(key)) return null;
  if (HISTORY_DETAIL_AUCTION_SKIP_KEYS.has(key)) return null;
  if (HISTORY_FIELD_LABELS[key]) return HISTORY_FIELD_LABELS[key];
  return titleCaseLabel(key);
}

function historyEventTitle(typeKey: string, sourceLabel: string | null): string {
  const rawKey = normalizeHistoryEventKey(typeKey);
  const cleanedLabel = sourceLabel?.trim() || null;
  const labelKey = normalizeHistoryEventKey(cleanedLabel);
  const labelIsRawKey = !!cleanedLabel && /^[a-z0-9_+]+$/i.test(cleanedLabel);

  // Spaced API keys ("my car accident list") and snake_case keys map to human titles.
  const fromLabel = mapHistoryEventKey(labelKey);
  if (fromLabel) {
    // Keep the provider's casing when it already matches the mapped title.
    if (cleanedLabel && !labelIsRawKey && cleanedLabel.toLowerCase() === fromLabel.toLowerCase()) {
      return cleanedLabel;
    }
    return fromLabel;
  }

  // Prefer a real human source_label (e.g. "Transfer of Ownership") over the type-key map.
  if (cleanedLabel && !labelIsRawKey) {
    return cleanedLabel;
  }

  const fromType = mapHistoryEventKey(rawKey);
  if (fromType) return fromType;

  if (cleanedLabel) return titleCaseLabel(cleanedLabel) ?? cleanedLabel;
  return titleCaseLabel(rawKey) ?? "History event";
}

/** Format detail values — numbers/booleans must not fall through to field names. */
function detailValueAsText(v: unknown): string | null {
  if (v == null) return null;
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v === "string") {
    const t = v.trim();
    if (!t) return null;
    if (/^(true|yes)$/i.test(t)) return "Yes";
    if (/^(false|no)$/i.test(t)) return "No";
    return t;
  }
  return null;
}

/** Parse "607만원" / "98 만원" → KRW. */
function parseManwonToKrw(text: string | null | undefined): number | null {
  if (!text) return null;
  const m = text.replace(/,/g, "").match(/([\d.]+)\s*만\s*원/i);
  if (m) {
    const n = Number(m[1]);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 10_000) : null;
  }
  // Already-translated "6.07 million won" style
  const mil = text.replace(/,/g, "").match(/([\d.]+)\s*million\s+won/i);
  if (mil) {
    const n = Number(mil[1]);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 1_000_000) : null;
  }
  return parseMoneyish(text);
}

function pushHistoryDetailPair(
  out: Array<{ label: string; value: string }>,
  labelRaw: string | null | undefined,
  valueRaw: unknown,
): void {
  const value = detailValueAsText(valueRaw);
  if (!value) return;
  const key = normalizeHistoryEventKey(labelRaw);
  if (HISTORY_DETAIL_SKIP_KEYS.has(key) || HISTORY_DETAIL_AUCTION_SKIP_KEYS.has(key)) return;
  if (isGenericHistoryDetailLabel(key)) return;
  const label = humanizeHistoryFieldLabel(labelRaw);
  if (!label) return;
  // Skip rows where the "value" is just the field key repeated.
  const normLabel = label.toLowerCase().replace(/[\s_-]+/g, "");
  const normValue = value.toLowerCase().replace(/[\s_-]+/g, "");
  if (normLabel && normLabel === normValue) return;
  if (/^[a-z][a-z0-9_]*$/i.test(value) && HISTORY_FIELD_LABELS[value.toLowerCase()]) return;
  out.push({ label, value });
}

/**
 * Drop owner-change noise (seq / type that only restates the title) and auction junk.
 */
function refineHistoryEventDetails(
  title: string,
  typeKey: string,
  pairs: Array<{ label: string; value: string }>,
): Array<{ label: string; value: string }> {
  const titleNorm = title.toLowerCase().replace(/[\s_-]+/g, "");
  const isOwner = /owner/i.test(typeKey) || /owner/i.test(title);
  const out: Array<{ label: string; value: string }> = [];
  for (const p of pairs) {
    const labelKey = normalizeHistoryEventKey(p.label);
    if (HISTORY_DETAIL_AUCTION_SKIP_KEYS.has(labelKey) || isGenericHistoryDetailLabel(labelKey)) {
      continue;
    }
    const valueNorm = p.value.toLowerCase().replace(/[\s_-]+/g, "");
    // "Event type: Owner change" under an Owner change card is noise.
    if (isOwner && (/^(event_type|type|seq|owner)$/.test(labelKey) || labelKey === "owner_#")) {
      if (valueNorm === titleNorm || /^\d+$/.test(p.value.trim())) continue;
      if (/owner\s*change|transfer\s*of\s*ownership/i.test(p.value)) continue;
    }
    if (valueNorm && valueNorm === titleNorm) continue;
    out.push(p);
  }
  return detailsFromPairs(out);
}

/**
 * VHR history event details → structured label/value pairs.
 * Never dumps missing-value field names into the subtitle.
 */
function extractHistoryEventDetails(details: unknown): Array<{ label: string; value: string }> {
  if (!Array.isArray(details)) return [];
  const out: Array<{ label: string; value: string }> = [];

  for (const d of details) {
    // Bare primitives without a field name are not useful (became "Detail 1/2").
    if (typeof d === "string" || typeof d === "number" || typeof d === "boolean") {
      continue;
    }
    if (!d || typeof d !== "object" || Array.isArray(d)) continue;
    const row = d as Record<string, unknown>;

    // Nested bag: { value: { insurance_amount: "607만원", painting: true, ... } }
    const nested =
      (row.value && typeof row.value === "object" && !Array.isArray(row.value)
        ? (row.value as Record<string, unknown>)
        : null)
      ?? (row.data && typeof row.data === "object" && !Array.isArray(row.data)
        ? (row.data as Record<string, unknown>)
        : null);

    if (nested) {
      for (const [k, v] of Object.entries(nested)) {
        if (HISTORY_DETAIL_SKIP_KEYS.has(k)) continue;
        pushHistoryDetailPair(out, k, v);
      }
      continue;
    }

    // Flat claim bag on the detail row itself (common for accident lists).
    const looksLikeClaimBag =
      "insurance_amount" in row
      || "repair_estimate_amount" in row
      || "insurance_money" in row
      || ("amount" in row && ("painting" in row || "wage" in row || "component" in row));

    if (looksLikeClaimBag) {
      for (const [k, v] of Object.entries(row)) {
        if (HISTORY_DETAIL_SKIP_KEYS.has(k)) continue;
        if (k === "value_text" || k === "value" || k === "value_number" || k === "value_bool") continue;
        pushHistoryDetailPair(out, k, v);
      }
      // Prefer explicit value_text when present (e.g. summary line).
      if (str(row.value_text) && out.length === 0) {
        const summaryLabel = str(row.source_label);
        if (summaryLabel && !isGenericHistoryDetailLabel(summaryLabel)) {
          pushHistoryDetailPair(out, summaryLabel, row.value_text);
        }
      }
      continue;
    }

    const label = str(row.source_label) ?? str(row.label) ?? str(row.key) ?? str(row.id);
    const value =
      detailValueAsText(row.value_text)
      ?? detailValueAsText(row.value)
      ?? detailValueAsText(row.value_number)
      ?? detailValueAsText(row.value_bool);
    // Never fall back to source_label as the displayed value (that produced the dumps).
    if (!value) continue;
    // Classify unlabeled numeric/text rows from known source_label values.
    if (!label || isGenericHistoryDetailLabel(label)) {
      if (/^\d+$/.test(value)) continue; // orphan sequence numbers
      // Usage / body style text can stand alone under a better label.
      if (/personal|commercial|business|rental|passenger|cargo|truck/i.test(value)) {
        pushHistoryDetailPair(out, /passenger|cargo|truck|body/i.test(value) ? "body" : "usage", value);
      }
      continue;
    }
    pushHistoryDetailPair(out, label, value);
  }

  return detailsFromPairs(out);
}

function formatHistoryDetailsSubtitle(
  pairs: Array<{ label: string; value: string }>,
): string | null {
  if (!pairs.length) return null;
  // Prefer human facts over ordinals / event-type restatements.
  const useful = pairs.filter((p) => {
    const key = normalizeHistoryEventKey(p.label);
    if (/^(owner|#|seq|event_type|type)$/.test(key) || key === "owner_#") return false;
    if (HISTORY_DETAIL_AUCTION_SKIP_KEYS.has(key)) return false;
    return true;
  });
  const use = useful.length ? useful : pairs;
  // Short values (usage, registration codes) → values only.
  const valuesOnly = use.every(
    (p) => p.value.length <= 40 && !/payout|estimate|labor|paint|amount|count/i.test(p.label),
  );
  if (valuesOnly) {
    const vals = [...new Set(use.map((p) => p.value))];
    return vals.join(" · ") || null;
  }
  return use.map((p) => `${p.label}: ${p.value}`).join(" · ");
}

/**
 * Odometer from free text — only explicit km / 킬로 / 주행거리 readings.
 * Never strip bare digits from dates ("2018년 06월"), amounts ("461만원"), or years.
 */
export function extractExplicitRegistryMileageKm(
  text: string | null | undefined,
): number | null {
  if (!text) return null;
  const s = text.trim();
  if (!s) return null;
  if (/만원|krw|₩|\bwon\b|\$|usd|eur|€/i.test(s) && !/(?:km|킬로|주행거리)/i.test(s)) {
    return null;
  }

  // "주행거리 66,075km" / "주행거리: 66075" / "Driving distance 49,837 km"
  const hangul = s.match(/주행거리\s*[:：]?\s*([\d,.\s]+)\s*(?:km|킬로)?/i);
  if (hangul?.[1]) {
    const n = Number(hangul[1].replace(/[^\d]/g, ""));
    const km = plausibleOdometerKm(Number.isFinite(n) ? n : null);
    if (km != null && km > 0) return km;
  }

  const withUnit = s.match(/(\d[\d\s.,]*)\s*(?:km|킬로)/i);
  if (withUnit?.[1]) {
    const n = Number(withUnit[1].replace(/[^\d]/g, ""));
    const km = plausibleOdometerKm(Number.isFinite(n) ? n : null);
    if (km != null && km > 0) return km;
  }

  return null;
}

function mileageFieldBareDigits(value: string): number | null {
  const t = value.trim();
  // Reject date-like / period / currency bags even on a mileage-labeled field.
  if (
    /년|월|일|january|february|march|april|may|june|july|august|september|october|november|december|\d{4}\s*[-~./]\s*\d{1,2}|만원|won|krw|₩/i.test(
      t,
    )
  ) {
    return null;
  }
  if (!/^\d{1,3}(?:[,\s]\d{3})*$|^\d{1,6}$/.test(t)) return null;
  const n = Number(t.replace(/[^\d]/g, ""));
  return plausibleOdometerKm(Number.isFinite(n) ? n : null);
}

/** Pull odometer km from VHR history detail bags / Hangul "주행거리 … km" subtitles. */
export function historyEventMileageKm(
  pairs: Array<{ label: string; value: string }>,
  subtitle: string | null,
  title: string,
): number | null {
  for (const p of pairs) {
    const labelKey = normalizeHistoryEventKey(p.label);
    const labelLooksMileage =
      /driving.?distance|mileage|odometer|주행거리|drown|drone/i.test(p.label)
      || /driving_distance|mileage|odometer/.test(labelKey);
    if (labelLooksMileage) {
      const km =
        extractExplicitRegistryMileageKm(p.value)
        ?? mileageFieldBareDigits(p.value);
      if (km != null && km > 0) return km;
    }
    const fromValue = extractExplicitRegistryMileageKm(p.value);
    if (fromValue != null) return fromValue;
  }
  // Subtitle/title: unit or 주행거리 required — never bare digit scrape.
  return (
    extractExplicitRegistryMileageKm(subtitle)
    ?? extractExplicitRegistryMileageKm(title)
  );
}

function registryMileageTimelineSource(type: string, title: string): string {
  if (type === "inspection" || /inspect|정비|maintenance|repair/i.test(title)) {
    return "Korean inspection";
  }
  if (type === "owner_change" || /owner|ownership|transfer|당사자|거래/i.test(title)) {
    return "Korean ownership";
  }
  if (type === "export" || /export/i.test(title)) return "Export declaration";
  if (type === "first_registration" || type === "delivery") return "First registration";
  return "Korean registry";
}

function historyAccidentMoney(pairs: Array<{ label: string; value: string }>): {
  krw: number | null;
  paint: boolean;
  labor: boolean;
  claimCount: number | null;
} {
  let krw: number | null = null;
  let paint = false;
  let labor = false;
  let claimCount: number | null = null;
  for (const p of pairs) {
    if (/insurance payout$/i.test(p.label) || /repair estimate/i.test(p.label) || /reserve amount/i.test(p.label)) {
      const n = parseManwonToKrw(p.value);
      if (n != null && (krw == null || n > krw)) krw = n;
    }
    if (/paint/i.test(p.label) && /yes|painted|true/i.test(p.value)) paint = true;
    if (/^Painted$/i.test(p.value) || /^painting$/i.test(p.value)) paint = true;
    if (/labor/i.test(p.label) && /yes|true|\d/i.test(p.value)) labor = true;
    if (/claim count/i.test(p.label)) {
      const n = Number(p.value);
      if (Number.isFinite(n)) claimCount = n;
    }
  }
  return { krw, paint, labor, claimCount };
}

function sectionsOf(body: Record<string, unknown>): Array<Record<string, unknown>> {
  const source =
    body.source && typeof body.source === "object" && !Array.isArray(body.source)
      ? (body.source as Record<string, unknown>)
      : body;
  const sections = source.sections;
  if (!Array.isArray(sections)) return [];
  return sections.filter((s): s is Record<string, unknown> => !!s && typeof s === "object" && !Array.isArray(s));
}

/** Carstat Archive Alpha (2) / Archive Beta (3). */
function payloadSourceId(body: Record<string, unknown>): number | null {
  const source =
    body.source && typeof body.source === "object" && !Array.isArray(body.source)
      ? (body.source as Record<string, unknown>)
      : null;
  const id = num(source?.id);
  return id != null && Number.isFinite(id) ? id : null;
}

const VHR_ARCHIVE_SOURCE_IDS = new Set([2, 3]);

function mileageRowKey(date: string | null | undefined, odometer: number | null | undefined, source: string | null | undefined): string {
  return `${date ?? ""}|${odometer ?? ""}|${source ?? ""}`;
}

/** Archive Alpha playground NA label + common archive listing marketplace names. */
function isArchiveListingMileageSource(source: string | null | undefined): boolean {
  const s = String(source ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!s) return false;
  return (
    /^us\s*auction$/.test(s)
    || /^european\s*vehicle\s*auction$/.test(s)
    || /^listing$/.test(s)
    || /^sale\s*listing$/.test(s)
    || /^marketplace(\s*listing)?$/.test(s)
  );
}

function itemsOf(section: Record<string, unknown>): Array<Record<string, unknown>> {
  const items = section.items;
  if (!Array.isArray(items)) return [];
  return items.filter((i): i is Record<string, unknown> => !!i && typeof i === "object" && !Array.isArray(i));
}

function mergeUniqueByKey<T extends Record<string, unknown>>(
  rows: T[],
  keyFn: (row: T) => string,
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const row of rows) {
    const k = keyFn(row);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(row);
  }
  return out;
}

/** True when `a` is a better (earlier) event date than `b`. Undated sorts last. */
function isEarlierEventDate(a: string | null | undefined, b: string | null | undefined): boolean {
  const da = a ?? "";
  const db = b ?? "";
  if (da && db) return da < db;
  if (da) return true;
  return false;
}

/**
 * Keep one row per flag type (earliest date). Single pass, allocates only when
 * duplicates exist — Carstat repeats total_loss/flood across sections.
 */
function collapseFlagEventRows<T extends { type?: string | null; date?: string | null }>(
  rows: T[],
  typeA: string,
  typeB: string,
): T[] {
  if (rows.length < 2) return rows;
  let aIdx = -1;
  let bIdx = -1;
  let aCount = 0;
  let bCount = 0;
  for (let i = 0; i < rows.length; i++) {
    const t = rows[i]!.type;
    if (t === typeA) {
      aCount++;
      if (aIdx < 0 || isEarlierEventDate(rows[i]!.date, rows[aIdx]!.date)) aIdx = i;
    } else if (t === typeB) {
      bCount++;
      if (bIdx < 0 || isEarlierEventDate(rows[i]!.date, rows[bIdx]!.date)) bIdx = i;
    }
  }
  if (aCount <= 1 && bCount <= 1) return rows;

  const out: T[] = [];
  for (let i = 0; i < rows.length; i++) {
    const t = rows[i]!.type;
    if (t === typeA) {
      if (i === aIdx) out.push(rows[i]!);
      continue;
    }
    if (t === typeB) {
      if (i === bIdx) out.push(rows[i]!);
      continue;
    }
    out.push(rows[i]!);
  }
  return out;
}

/** Hero km = latest dated plausible reading (not global max across mashups). */
function latestPlausibleOdometer(
  rows: Array<{ date?: string | null; odometer?: number | null }>,
): number | null {
  let bestDate = "";
  let bestOdo: number | null = null;
  let undatedMax: number | null = null;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const o = plausibleOdometerKm(row.odometer);
    if (o == null) continue;
    const d = row.date ?? "";
    if (!d) {
      if (undatedMax == null || o > undatedMax) undatedMax = o;
      continue;
    }
    if (!bestDate || d > bestDate) {
      bestDate = d;
      bestOdo = o;
    } else if (d === bestDate && (bestOdo == null || o > bestOdo)) {
      bestOdo = o;
    }
  }
  return bestOdo ?? undatedMax;
}

/**
 * `reportVin` must already be uppercase. Avoids reallocating the report VIN
 * on every listing/inspection row.
 */
function listingVinMatchesReport(
  item: Record<string, unknown>,
  reportVin: string | null,
): boolean {
  if (!reportVin) return true;
  let raw = str(item.vin) ?? str(item.vehicle_vin);
  if (!raw) {
    const vehicle = item.vehicle;
    if (vehicle && typeof vehicle === "object" && !Array.isArray(vehicle)) {
      raw = str((vehicle as Record<string, unknown>).vin);
    }
  }
  if (!raw) return true;
  if (raw.length === reportVin.length) return raw.toUpperCase() === reportVin;
  return raw.toUpperCase().replace(/[^A-HJ-NPR-Z0-9]/g, "") === reportVin;
}

function mileageSourceRank(source: unknown): number {
  const s = String(source ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!s) return 0;
  if (/copart/.test(s)) return 100;
  if (/iaai|insurance\s*auto\s*auction/.test(s)) return 95;
  if (/encar/.test(s)) return 85;
  if (/manheim/.test(s)) return 80;
  if (/korean\s*inspection|inspection|registry|insurance|export/.test(s)) return 70;
  if (/european\s*marketplace|korean\s*marketplace|us\s*auction|^listing$|^sale\s*listing$|^marketplace$/.test(s)) {
    return 5;
  }
  return 40;
}

function sameDayOdometersClose(a: number, b: number): boolean {
  const diff = Math.abs(a - b);
  if (diff <= 500) return true;
  const max = Math.max(a, b);
  return max > 0 && diff / max <= 0.015;
}

function mileageDamageRichness(row: Record<string, unknown>): number {
  const primary = String(row.primaryDamage ?? row.damage ?? "").trim();
  const secondary = String(row.secondaryDamage ?? "").trim();
  let score = primary.length + (secondary ? secondary.length + 12 : 0);
  if (/^cosmetic$/i.test(primary) && !secondary) score -= 8;
  return score;
}

/** One reading per day when provider stubs disagree by tens of km. */
function consolidateSameDayMileage<T extends Record<string, unknown>>(rows: T[]): T[] {
  if (rows.length <= 1) return rows;
  const byDate = new Map<string, T[]>();
  const undated: T[] = [];
  for (const row of rows) {
    const date = dateOnly(row.date) ?? String(row.date ?? "").slice(0, 10);
    if (!date) {
      undated.push(row);
      continue;
    }
    const bucket = byDate.get(date) ?? [];
    bucket.push(row);
    byDate.set(date, bucket);
  }

  const out: T[] = [...undated];
  for (const group of byDate.values()) {
    const clusters: T[][] = [];
    for (const row of group) {
      const odo = num(row.odometer);
      let placed = false;
      for (const cluster of clusters) {
        const seed = num(cluster[0]?.odometer);
        if (odo != null && seed != null && sameDayOdometersClose(odo, seed)) {
          cluster.push(row);
          placed = true;
          break;
        }
      }
      if (!placed) clusters.push([row]);
    }
    for (const cluster of clusters) {
      const strong = cluster.filter((r) => mileageSourceRank(r.source) > 5);
      const usable = strong.length > 0 ? strong : cluster;
      const merged = usable.reduce((a, b) => {
        const aRank = mileageSourceRank(a.source);
        const bRank = mileageSourceRank(b.source);
        const preferA =
          aRank > bRank
          || (aRank === bRank && mileageDamageRichness(a) >= mileageDamageRichness(b));
        const primary = preferA ? a : b;
        const secondary = preferA ? b : a;
        return {
          ...secondary,
          ...primary,
          date: primary.date || secondary.date,
          odometer: primary.odometer ?? secondary.odometer,
          unit: primary.unit || secondary.unit,
          source: primary.source || secondary.source,
          primaryDamage: primary.primaryDamage || primary.damage || secondary.primaryDamage || secondary.damage,
          secondaryDamage: primary.secondaryDamage || secondary.secondaryDamage,
          auctionPrice: primary.auctionPrice ?? secondary.auctionPrice,
          currency: primary.currency || secondary.currency,
        };
      });
      out.push(merged);
    }
  }
  return out;
}

/**
 * Normalize one or more VHR JSON payloads into a single structured report.
 */
export function normalizeCarstatVhrJsonPayloads(
  payloads: unknown[],
  meta?: { vin?: string },
): NormalizedVinData {
  // Always strip Cyrillic / Hangul labels before mapping (Carstat often ships RU/KO on "en" reports).
  const translatedPayloads = payloads.map((p) => {
    let next = p;
    if (payloadContainsCyrillic(next)) next = translateVhrJsonRuToEn(next);
    if (payloadContainsHangul(next)) next = translateVhrJsonKoToEn(next);
    return next;
  });
  const mileageHistory: NonNullable<NormalizedVinData["mileageHistory"]> = [];
  const auctionHistory: NonNullable<NormalizedVinData["auctionHistory"]> = [];
  const accidents: NonNullable<NormalizedVinData["accidents"]> = [];
  const insuranceClaims: NonNullable<NormalizedVinData["insuranceClaims"]> = [];
  const serviceHistory: NonNullable<NormalizedVinData["serviceHistory"]> = [];
  const recallHistory: NonNullable<NormalizedVinData["recallHistory"]> = [];
  const registryHistory: NonNullable<NormalizedVinData["registryHistory"]> = [];
  const vehicleExtras: NonNullable<NormalizedVinData["vehicleExtras"]> = [];
  const ownerHistory: NonNullable<NormalizedVinData["ownerHistory"]> = [];
  const photos: string[] = [];
  const photosHd: string[] = [];
  const otherMedia: OtherMediaItem[] = [];
  const estimateCandidates: Array<{ value: number; currency: string; rank: number }> = [];
  /** Sale prices grouped by currency — never mix KRW millions into EUR/USD averages. */
  const salePricesByCurrency = new Map<string, number[]>();

  let make: string | null = null;
  let model: string | null = null;
  let year: number | null = null;
  let trim: string | null = null;
  let engine: string | null = null;
  let transmission: string | null = null;
  let fuelType: string | null = null;
  let bodyType: string | null = null;
  let color: string | null = null;
  let country: string | null = null;
  let hp: number | null = null;
  let cylinders: number | null = null;
  let odometer: number | null = null;
  let isFlooded: boolean | null = null;
  let isSalvage: boolean | null = null;
  let isTaxi: boolean | null = null;
  // Always false at emit — Carstat has no reliable "currently stolen" field.
  const isStolen = false;
  let lastAuctionPrice: number | null = null;
  let lastAuctionDate: string | null = null;
  let marketCurrency: string | null = "USD";
  let ownerCount: number | null = null;
  let accidentCountHint: number | null = null;
  let sawKoreanInsurance = false;
  /** Encar / KR inspection dossier (not just a stray listing stub). */
  let sawKoreanInspection = false;
  /**
   * Source-68 payload with real market history (export, ownership, claims, mileage, …).
   * car_info / specs alone stay weak so NA mashups do not flip country.
   */
  let koreanInsuranceStrong = false;
  /** Mileage rows pushed from Archive Alpha/Beta listings — drop when KR insurance is present. */
  const archiveListingMileageKeys = new Set<string>();
  let sawHistoryMileage = false;
  let krIdentity: {
    make?: string | null;
    model?: string | null;
    year?: number | null;
    trim?: string | null;
    engine?: string | null;
    fuelType?: string | null;
    bodyType?: string | null;
  } | null = null;

  // Report capture time — last-resort date for Copart/IAAI rows that omit sale_date.
  let envelopeDate: string | null = null;
  let illustrativeDemo = false;
  for (const rawPayload of translatedPayloads) {
    if (!rawPayload || typeof rawPayload !== "object" || Array.isArray(rawPayload)) continue;
    const body = rawPayload as Record<string, unknown>;
    envelopeDate =
      envelopeDate
      ?? dateOnly(body.generated_at)
      ?? dateOnly(body.created_at)
      ?? dateOnly(body.checked_at);
    if (isCarstatIllustrativeDemoPayload(body)) illustrativeDemo = true;
  }

  // Decode origin up front so listing hygiene can drop EU/KR mashups on NA VINs.
  const vinEarly = meta?.vin?.trim().toUpperCase() || null;
  let decodedCountry: string | null = null;
  if (vinEarly && vinEarly.length === 17) {
    try {
      const decoded = decodeVin(vinEarly);
      if (decoded.make) make = decoded.make;
      if (year == null && typeof decoded.year === "number") year = decoded.year;
      if (decoded.country) {
        decodedCountry = decoded.country;
        country = decoded.country;
      }
    } catch {
      // ignore — VHR fields still deliver
    }
  }
  const koreanVinEarly = !!vinEarly && /^K/i.test(vinEarly);
  const naOriginEarly = isNorthAmericanCountry(decodedCountry);

  for (const rawPayload of translatedPayloads) {
    if (!rawPayload || typeof rawPayload !== "object" || Array.isArray(rawPayload)) continue;
    const body = rawPayload as Record<string, unknown>;
    const payloadId = payloadSourceId(body);
    const payloadIsArchive = payloadId != null && VHR_ARCHIVE_SOURCE_IDS.has(payloadId);

    for (const section of sectionsOf(body)) {
      const type = str(section.type)?.toLowerCase() ?? "";

      if (type === "vehicles" || type === "vehicle") {
        for (const item of itemsOf(section)) {
          const title = localizedText(item.title) ?? str(item.title);
          const parsed = parseVehicleTitle(title);
          year = year ?? num(item.year) ?? parsed.year;
          make = make ?? parsed.make;
          model = model ?? parsed.model;
          trim = trim ?? parsed.trim;
          bodyType = bodyType
            ?? titleCaseLabel(str(item.body_type_label))
            ?? mapEnum(BODY_TYPE, item.body_type ?? item.bodyType);
          fuelType = fuelType
            ?? titleCaseLabel(str(item.fuel_label))
            ?? mapEnum(FUEL, item.fuel ?? item.fuel_type ?? item.fuelType);
          transmission = transmission
            ?? titleCaseLabel(str(item.transmission_label))
            ?? mapEnum(TRANSMISSION, item.transmission);
          color = color ?? (
            str(item.color_label)
            ?? (typeof item.color === "string" ? str(item.color) : null)
          );
          hp = hp ?? num(item.hp ?? item.horsepower);
          cylinders = cylinders ?? num(item.cylinders);
          const engineSize = num(item.engine_size ?? item.engineSize);
          if (engineSize != null && !engine) engine = `${engineSize} cc`;
          country = country
            ?? str(item.country_iso)
            ?? str(item.country)
            ?? mapCarstatCountryId(item.country_id)
            ?? mapCarstatCountryId(item.manufacturer_country_id);
          pushExtra(
            vehicleExtras,
            "drive_wheel",
            "Drive",
            titleCaseLabel(str(item.drive_wheel_label)) ?? mapEnum({ 1: "FWD", 2: "RWD", 3: "AWD", 4: "4WD" }, item.drive_wheel),
          );
          pushExtra(vehicleExtras, "vehicle_type", "Vehicle type", titleCaseLabel(str(item.vehicle_type_label)));
          pushExtra(vehicleExtras, "fuel", "Fuel", fuelType);
          pushExtra(vehicleExtras, "body", "Body", bodyType);
          pushExtra(vehicleExtras, "transmission", "Transmission", transmission);
          pushExtra(vehicleExtras, "color", "Color", color ? titleCaseLabel(color) ?? color : null);
          pushExtra(vehicleExtras, "cylinders", "Cylinders", cylinders);
          pushExtra(vehicleExtras, "hp", "Horsepower", hp != null ? `${hp} hp` : null);
        }
        continue;
      }

      if (type === "listings" || type === "listing" || type === "auctions" || type === "auction") {
        for (const item of itemsOf(section)) {
          // Skip foreign-VIN listing mashups (wrong photos / odo / damage on this report).
          if (!listingVinMatchesReport(item, vinEarly)) continue;
          const date =
            dateOnly(item.sale_date)
            ?? dateOnly(item.auction_date)
            ?? dateOnly(item.auction_at)
            ?? dateOnly(item.sale_datetime)
            ?? dateOnly(item.first_seen)
            ?? dateOnly(item.last_seen_at)
            ?? dateOnly(item.updated_at)
            ?? dateOnly(item.created_at)
            // Copart often ships sale_date:null; use report capture day rather than "Not reported".
            ?? envelopeDate;
          const odoKm = num(item.odometer_km ?? item.odometer ?? item.mileage);
          const odoMi = num(item.odometer_mi ?? item.odometer_miles);
          // Prefer km; convert miles-only readings so history stays in km.
          // Quarantine KRW-scale / impossible values at ingest (not only at the end).
          const odo = plausibleOdometerKm(
            odoKm ?? (odoMi != null ? Math.round(odoMi * 1.60934) : null),
          );
          const srcData =
            item.source_data && typeof item.source_data === "object" && !Array.isArray(item.source_data)
              ? (item.source_data as Record<string, unknown>)
              : null;
          const marketplaceRaw = str(item.marketplace) ?? str(item.auction_name) ?? str(item.seller);
          // Archive Alpha EU/KR generic marketplace labels — mashup fiction, skip.
          // Keep "US auction" (price/odo/damage); strip Euro 6 / stub service separately.
          if (isPlaygroundGenericMarketplace(marketplaceRaw) || isPlaygroundGenericMarketplace(prettyMarketplace(marketplaceRaw))) {
            continue;
          }
          const listingCurrency = resolveListingCurrency(item, srcData, marketplaceRaw);
          const rawPrice = num(
            item.final_price
            ?? item.finalPrice
            ?? item.final_bid
            ?? item.price_with_tax
            ?? item.price,
          );
          const priced = rawPrice != null && rawPrice > 0
            ? sanitizeMoney(rawPrice, listingCurrency)
            : null;
          const price = priced?.value ?? null;
          const currency = priced?.currency ?? listingCurrency;
          const openingBidRaw = num(item.bid ?? item.opening_bid ?? item.openingBid);
          const openingBid = openingBidRaw != null && openingBidRaw > 0 ? openingBidRaw : null;
          const rawBuyNow = num(item.buy_now_price ?? item.buyNowPrice);
          const buyNow = rawBuyNow != null && rawBuyNow > 0
            ? sanitizeMoney(rawBuyNow, listingCurrency)
            : null;
          const buyNowPrice = buyNow?.value ?? null;
          const rawAcv = num(item.actual_cash_value ?? item.acv);
          const acvMoney = rawAcv != null && rawAcv > 0
            ? sanitizeMoney(rawAcv, listingCurrency)
            : null;
          const rawPre = num(item.pre_accident_price);
          const preMoney = rawPre != null && rawPre > 0
            ? sanitizeMoney(rawPre, listingCurrency)
            : null;
          const rawRepair = num(item.estimate_repair_price ?? item.repair_estimate);
          const repairMoney = rawRepair != null && rawRepair > 0
            ? sanitizeMoney(rawRepair, listingCurrency)
            : null;
          const priceWithoutTax = num(item.price_without_tax);
          const loc =
            item.location_details && typeof item.location_details === "object" && !Array.isArray(item.location_details)
              ? (item.location_details as Record<string, unknown>)
              : {};
          // Customer-facing fallback — never show bare "Listing" on the mileage timeline.
          const marketplace = prettyMarketplace(marketplaceRaw) ?? "Sale listing";
          const listingCountry =
            str(loc.country)
            ?? str(item.seller_country)
            ?? inferListingCountry(item, marketplaceRaw, currency);
          // NA-origin VINs: keep USA/Canada sale markets only (drop Encar/EU/Asia mashups).
          if (
            naOriginEarly
            && !koreanVinEarly
            && isNonNorthAmericanSaleMarket(marketplaceRaw, listingCountry, currency)
          ) {
            continue;
          }
          // Drop playground / conflicting place mashups (Houston + Germany, "Demo region").
          const rawCity = str(loc.city) ?? str(item.city) ?? str(item.seller_location);
          const rawState = str(loc.region ?? loc.state) ?? str(item.state) ?? str(item.region);
          const place = sanitizeListingPlace(rawCity, rawState, listingCountry, marketplace);
          const city = place.city;
          const state = place.state;
          const primaryDamage = resolveAuctionDamage(item, "primary");
          const secondaryDamage = resolveAuctionDamage(item, "secondary");
          const statusLabel = titleCaseLabel(str(item.status_label));
          const conditionLabel =
            titleCaseLabel(str(item.condition_label))
            ?? (typeof item.condition === "string" ? titleCaseLabel(str(item.condition)) : null);
          const lot = str(item.lot);
          // Sale-state only — never "Copart · Sold" / "IAAI · Sold" titles (marketplace stays in source).
          const lotStatus = statusLabel;
          if (isNaSalvageAuctionMarketplace(marketplaceRaw) || isNaSalvageAuctionMarketplace(marketplace)) {
            isSalvage = true;
          }

          // Archive-beta / rich listing identity (source 3) — use every vehicle field.
          make = make ?? str(item.make);
          model = model ?? str(item.model);
          year = year ?? num(item.first_reg_year) ?? num(item.year);
          trim = trim ?? str(item.trim_line) ?? str(item.trim);
          bodyType = bodyType
            ?? titleCaseLabel(str(item.body_clean_type))
            ?? titleCaseLabel(str(item.body_type));
          fuelType = fuelType ?? titleCaseLabel(str(item.fuel_type)) ?? titleCaseLabel(str(item.fuel));
          transmission = transmission ?? titleCaseLabel(str(item.gear_box)) ?? titleCaseLabel(str(item.transmission));
          color = color ?? str(item.body_color) ?? str(item.interior_color);
          hp = hp ?? num(item.hp);
          engine = engine ?? str(item.engine_descr);
          if (!engine) {
            const engineSize = num(item.engine_size ?? item.engineSize);
            if (engineSize != null) engine = `${engineSize} cc`;
          }
          // Manufacturing origin from archive-beta — keep before sale-market country.
          country = country ?? str(item.origin_country);

          // Prefer vehicle title from listing when vehicles section was thin.
          const listingTitle = localizedText(item.vehicle_title) ?? localizedText(item.title) ?? str(item.vehicle_title) ?? str(item.title);
          if (listingTitle && !make) {
            const parsed = parseVehicleTitle(listingTitle);
            year = year ?? parsed.year;
            make = make ?? parsed.make;
            model = model ?? parsed.model;
            trim = trim ?? parsed.trim;
          }

          // Always keep the reading — Copart/demo rows often omit sale_date.
          if (odo != null) {
            if (payloadIsArchive || isArchiveListingMileageSource(marketplace)) {
              archiveListingMileageKeys.add(mileageRowKey(date, odo, marketplace));
            }
            mileageHistory.push({
              date,
              odometer: odo,
              unit:
                str(item.mileage_name)
                ?? str(srcData?.odometer_unit)
                ?? "km",
              source: marketplace,
              primaryDamage,
              secondaryDamage,
              auctionPrice: price,
              currency: price != null ? currency : null,
              lotStatus,
            });
          }
          if (odoMi != null && odoMi > 0) {
            pushExtra(
              vehicleExtras,
              `odo_mi_${lot ?? date ?? marketplace}`,
              "Odometer (miles)",
              `${odoMi.toLocaleString()} mi`,
              date,
            );
          }
          if (item.archived === true) {
            pushExtra(vehicleExtras, `archived_${lot ?? marketplace}`, "Listing archived", "Yes", date);
          }
          // Never surface Listing ID / auction lot numbers in extras.
          pushExtra(
            vehicleExtras,
            `first_seen_${lot ?? marketplace}`,
            "First seen",
            dateOnly(item.first_seen) ?? dateOnly(item.created_at),
            dateOnly(item.first_seen) ?? dateOnly(item.created_at),
          );
          pushExtra(
            vehicleExtras,
            `last_seen_${lot ?? marketplace}`,
            "Last seen",
            dateOnly(item.last_seen_at) ?? dateOnly(item.updated_at),
            dateOnly(item.last_seen_at) ?? dateOnly(item.updated_at),
          );
          if (item.used === true) pushExtra(vehicleExtras, `used_${marketplace}`, "Condition class", "Used", date);
          if (item.used === false) pushExtra(vehicleExtras, `used_${marketplace}`, "Condition class", "New", date);
          pushExtra(vehicleExtras, `battery_${marketplace}`, "Battery size", item.battery_size != null ? String(item.battery_size) : null);
          pushExtra(vehicleExtras, `gears_${marketplace}`, "Gears", item.numbers_gears);

          auctionHistory.push({
            date,
            city,
            state,
            country: place.country,
            condition: conditionLabel,
            damage: primaryDamage,
            primaryDamage,
            secondaryDamage,
            titleStatus: null,
            openingBid,
            buyNowPrice,
            finalPrice: price,
            lotStatus,
            currency,
          });

          // Price history → chart / averages only (never mix KRW into EUR).
          // Do not emit separate auction-timeline rows — those clutter the report.
          const histSales = salePricesFromHistory(item.price_history, currency);
          for (const sale of histSales) {
            const bucket = salePricesByCurrency.get(sale.currency) ?? [];
            bucket.push(sale.value);
            salePricesByCurrency.set(sale.currency, bucket);
          }
          if (acvMoney) {
            estimateCandidates.push({ value: acvMoney.value, currency: acvMoney.currency, rank: 10 });
            pushExtra(
              vehicleExtras,
              `acv_${lot ?? date ?? marketplace}`,
              "Actual cash value (ACV)",
              `${acvMoney.value.toLocaleString("en-US")} ${acvMoney.currency}`,
              date,
            );
          }
          if (preMoney) {
            estimateCandidates.push({ value: preMoney.value, currency: preMoney.currency, rank: 20 });
            pushExtra(
              vehicleExtras,
              `pre_accident_${lot ?? date ?? marketplace}`,
              "Pre-accident value",
              `${preMoney.value.toLocaleString("en-US")} ${preMoney.currency}`,
              date,
            );
          }
          if (repairMoney) {
            // Skip junk repair estimates that are clearly not in listing currency scale
            // (playground sometimes reuses a USD repair figure on KRW rows).
            const repairOk =
              repairMoney.currency === "KRW"
                ? repairMoney.value >= 100_000
                : repairMoney.value < 1_000_000;
            if (repairOk) {
              pushExtra(
                vehicleExtras,
                `repair_est_${lot ?? date ?? marketplace}`,
                "Estimated repair cost",
                `${repairMoney.value.toLocaleString("en-US")} ${repairMoney.currency}`,
                date,
              );
            }
          }
          if (priceWithoutTax != null && priceWithoutTax > 0 && priceWithoutTax !== price) {
            const ex = sanitizeMoney(priceWithoutTax, currency);
            pushExtra(
              vehicleExtras,
              `price_ex_tax_${lot ?? date ?? marketplace}`,
              "Price without tax",
              `${ex.value.toLocaleString("en-US")} ${ex.currency}`,
              date,
            );
          }
          if (buyNow && buyNowPrice != null) {
            estimateCandidates.push({ value: buyNow.value, currency: buyNow.currency, rank: 40 });
          }

          // Do NOT invent accident rows from every auction damage id — that makes
          // Copart/IAAI/Encar look like three separate major crashes. Real claims
          // come from korean_history / insurance sections below.

          const imgs = Array.isArray(item.images) ? item.images : [];
          for (const img of imgs) {
            let u: string | null = null;
            if (typeof img === "string") u = str(img);
            else if (img && typeof img === "object" && !Array.isArray(img)) {
              const row = img as Record<string, unknown>;
              u = str(row.url) ?? str(row.src) ?? str(row.image) ?? str(row.hd_url) ?? str(row.original_url);
            }
            if (!u) continue;
            if (!photos.includes(u)) photos.push(u);
            if (!photosHd.includes(u)) photosHd.push(u);
          }
          const mainImg = str(item.main_img) ?? str(item.thumbnail_url) ?? str(item.main_image);
          if (mainImg) {
            if (!photos.includes(mainImg)) photos.unshift(mainImg);
            if (!photosHd.includes(mainImg)) photosHd.unshift(mainImg);
          }

          if (odo != null && (odometer == null || odo > odometer)) odometer = odo;
          if (price != null && date && (!lastAuctionDate || date >= lastAuctionDate)) {
            lastAuctionPrice = price;
            lastAuctionDate = date;
            marketCurrency = currency;
          }
          // Sale-market country must not overwrite manufacturing origin.
          if (!country) country = listingCountry;

          pushExtra(vehicleExtras, `keys_${lot ?? date ?? marketplace}`, "Keys", item.keys_available != null ? item.keys_available : item.keys, date);
          pushExtra(vehicleExtras, `airbags_${lot ?? date ?? marketplace}`, "Airbags", titleCaseLabel(str(item.airbags_label)) ?? str(item.airbag_state), date);
          pushExtra(
            vehicleExtras,
            `odo_status_${lot ?? date ?? marketplace}`,
            "Odometer status",
            titleCaseLabel(str(item.odometer_status_label))
              ?? titleCaseLabel(str(item.odometer_status))
              ?? (typeof item.odometer_status === "string" ? str(item.odometer_status) : null),
            date,
          );
          pushExtra(vehicleExtras, `seller_type_${lot ?? date ?? marketplace}`, "Seller type", str(item.seller_type) ?? str(srcData?.seller && typeof srcData.seller === "object" ? (srcData.seller as Record<string, unknown>).type : null), date);
          pushExtra(vehicleExtras, `days_to_sell_${lot ?? date ?? marketplace}`, "Days to sell", item.days_to_sell, date);
          {
            const emissionStandard =
              str(item.emission_standard)
              ?? (srcData?.emissions && typeof srcData.emissions === "object"
                ? str((srcData.emissions as Record<string, unknown>).standard)
                : null);
            const co2Raw =
              item.co2
              ?? (srcData?.emissions && typeof srcData.emissions === "object"
                ? (srcData.emissions as Record<string, unknown>).co2_g_km
                : null);
            // Euro N / g/km CO₂ only belong on European-market listings — never on Copart/IAAI/US stubs.
            const europeanMarket = isEuropeanListingMarket(marketplace, place.country);
            if (emissionStandard && (!isEuroEmissionValue(emissionStandard) || europeanMarket)) {
              pushExtra(
                vehicleExtras,
                `emission_${lot ?? date ?? marketplace}`,
                "Emission standard",
                emissionStandard,
                date,
              );
            }
            if (co2Raw != null && europeanMarket) {
              pushExtra(vehicleExtras, `co2_${marketplace}`, "CO₂", `${co2Raw} g/km`);
            }
          }
          pushExtra(vehicleExtras, `seats_${marketplace}`, "Seats", item.seats);
          pushExtra(vehicleExtras, `doors_${marketplace}`, "Doors", item.numbers_doors);
          pushExtra(vehicleExtras, `drive_${marketplace}`, "Drive", item.four_wheel === true ? "AWD/4WD" : str(item.driving));
          pushExtra(vehicleExtras, `interior_${marketplace}`, "Interior color", str(item.interior_color));
          pushExtra(vehicleExtras, `extra_wheels_${marketplace}`, "Extra wheels", item.extra_wheels_set);
          pushExtra(vehicleExtras, `weight_${marketplace}`, "Curb weight", item.weight != null ? `${item.weight} kg` : null);
          if (item.length != null || item.width != null || item.height != null) {
            pushExtra(
              vehicleExtras,
              `dims_${marketplace}`,
              "Dimensions (L×W×H)",
              [item.length, item.width, item.height].filter((x) => x != null).join(" × ") + " mm",
            );
          }
          if (item.damaged === true && (primaryDamage || secondaryDamage)) {
            pushExtra(
              vehicleExtras,
              `listing_damage_${lot ?? date ?? marketplace}`,
              "Listing damage note",
              [primaryDamage, secondaryDamage].filter(Boolean).join(" · "),
              date,
            );
          }

          if (srcData) {
            const equip =
              srcData.equipment && typeof srcData.equipment === "object" && !Array.isArray(srcData.equipment)
                ? (srcData.equipment as Record<string, unknown>)
                : null;
            if (equip) {
              for (const [group, vals] of Object.entries(equip)) {
                if (!Array.isArray(vals)) continue;
                const joined = vals.map((v) => str(v)).filter(Boolean).join(", ");
                if (!joined) continue;
                pushExtra(vehicleExtras, `equip_${group}`, titleCaseLabel(group) ?? group, joined, date);
              }
            }
            const warranty =
              srcData.warranty && typeof srcData.warranty === "object" && !Array.isArray(srcData.warranty)
                ? (srcData.warranty as Record<string, unknown>)
                : null;
            if (warranty?.available) {
              pushExtra(vehicleExtras, "warranty", "Warranty", warranty.months != null ? `${warranty.months} months` : "Yes", date);
            }
            pushExtra(vehicleExtras, `listing_desc_${lot ?? date ?? marketplace}`, "Listing notes", str(srcData.description), date);

            const svc =
              srcData.service_history && typeof srcData.service_history === "object"
                ? (srcData.service_history as Record<string, unknown>)
                : null;
            // Auction/classifieds recycle a stub service_history — that is NOT workshop history,
            // and marketplace must never become the service "location" (European Marketplace bug).
            if (
              svc
              && !isAuctionOrClassifiedMarketplace(marketplace)
              && !isAuctionOrClassifiedMarketplace(marketplaceRaw)
            ) {
              const svcDate = dateOnly(svc.last_service_at);
              const svcOdo = num(svc.last_service_odometer_km);
              const svcLocation =
                str(svc.location)
                ?? str(svc.shop)
                ?? str(svc.dealer)
                ?? city;
              if (svcDate) {
                serviceHistory.push({
                  date: svcDate,
                  mileage: svcOdo,
                  title: "Service record",
                  description: svc.records_count != null ? `${svc.records_count} recorded visits` : "Service record",
                  location: svcLocation && !isAuctionOrClassifiedMarketplace(svcLocation) ? svcLocation : null,
                });
              }
            }
          }

          // Nested Korean history on Encar-style listings (playground + live).
          const kh =
            item.korean_history && typeof item.korean_history === "object" && !Array.isArray(item.korean_history)
              ? (item.korean_history as Record<string, unknown>)
              : null;
          const listingIsKoreanMarket =
            /encar/i.test(`${marketplace} ${marketplaceRaw ?? ""}`)
            || /korea|\bKR\b/i.test(String(place.country ?? ""))
            || currency === "KRW";
          const reportVin = meta?.vin?.trim().toUpperCase() || null;
          const reportIsKoreanVin = !!reportVin && /^K/i.test(reportVin);
          // Full KR domestic dossier / inspection mileage / insurance — Korean VINs only.
          // NA-origin cars must not inherit Encar nested KR inspection stubs.
          const allowFullKoreanListingDossier = reportIsKoreanVin;
          if (kh && listingIsKoreanMarket) {
            const inspect =
              kh.inspect && typeof kh.inspect === "object" && !Array.isArray(kh.inspect)
                ? (kh.inspect as Record<string, unknown>)
                : null;
            const inspectOuter =
              kh.inspect_outer && typeof kh.inspect_outer === "object" && !Array.isArray(kh.inspect_outer)
                ? (kh.inspect_outer as Record<string, unknown>)
                : null;
            const insurance =
              kh.insurance && typeof kh.insurance === "object" && !Array.isArray(kh.insurance)
                ? (kh.insurance as Record<string, unknown>)
                : null;

            if (allowFullKoreanListingDossier) {
              collectInspectionPhotosAndDocs(photos, photosHd, otherMedia, inspect);
              collectInspectionPhotosAndDocs(photos, photosHd, otherMedia, inspectOuter);
              collectOtherMediaFromRecord(otherMedia, insurance, "korean_insurance");
            }

            const inspDate =
              dateOnly(inspectOuter?.inspection_date)
              ?? dateOnly(inspect?.inspection_date)
              ?? date;
            const inspOdo = plausibleOdometerKm(
              num(inspectOuter?.odometer_km)
                ?? num((inspect?.vehicle as Record<string, unknown> | undefined)?.mileage_km),
            );
            if (allowFullKoreanListingDossier && inspDate && inspOdo != null) {
              sawKoreanInspection = true;
              mileageHistory.push({
                date: inspDate,
                odometer: inspOdo,
                unit: "km",
                source: "Korean inspection",
              });
              if (odometer == null || inspOdo > odometer) odometer = inspOdo;
            }

            // KR insurance claims + domestic dossier only for Korean VINs.
            // US Copart/IAAI cars must not grow a "Korea insurance summary" from Encar stubs.
            if (allowFullKoreanListingDossier) {
              const claims = Array.isArray(insurance?.accidents) ? insurance.accidents : [];
              for (const claim of claims) {
                if (!claim || typeof claim !== "object" || Array.isArray(claim)) continue;
                const c = claim as Record<string, unknown>;
                const claimDate = dateOnly(c.date);
                const claimCurrency = str(c.currency) ?? "KRW";
                const own = num(c.own_damage);
                const third = num(c.third_party_damage);
                const amount = own ?? third;
                insuranceClaims.push({
                  date: claimDate,
                  type: "Insurance claim",
                  lossAmount: amount,
                  description: [
                    own != null ? `Own damage ${own.toLocaleString("en-US")} ${claimCurrency}` : null,
                    third != null ? `Third party ${third.toLocaleString("en-US")} ${claimCurrency}` : null,
                  ].filter(Boolean).join(" · ") || null,
                });
                accidents.push({
                  date: claimDate,
                  description: "Korean insurance accident",
                  type: "insurance",
                  lossAmount: amount,
                  currency: claimCurrency,
                  country: "KR",
                  severity: severityFromKoreanLoss(amount),
                });
              }
            }

            if (allowFullKoreanListingDossier) {
              sawKoreanInspection = true;
              const overall = titleCaseLabel(str(inspect?.overall_result));
              pushExtra(vehicleExtras, "korean_inspection_result", "Korean inspection", overall, inspDate);

              const panels = Array.isArray(inspect?.body_panels) ? inspect.body_panels : [];
              for (const panel of panels) {
                if (!panel || typeof panel !== "object" || Array.isArray(panel)) continue;
                const p = panel as Record<string, unknown>;
                const partRaw = str(p.part);
                const part = titleCaseLabel(partRaw) ?? partRaw;
                const action = titleCaseLabel(str(p.action)) ?? str(p.action);
                if (!part) continue;
                // Feed the body diagram (merge/dedupe) — never invent accident-history rows.
                pushRepairPartExtra(
                  vehicleExtras,
                  repairPartCategoryFromIssueTypes([action], action),
                  part,
                  inspDate,
                );
              }

              const options =
                kh.options && typeof kh.options === "object" && !Array.isArray(kh.options)
                  ? (kh.options as Record<string, unknown>)
                  : null;
              if (options) {
                for (const [group, vals] of Object.entries(options)) {
                  if (!Array.isArray(vals)) continue;
                  const joined = vals.map((v) => str(v)).filter(Boolean).join(", ");
                  if (!joined) continue;
                  pushExtra(vehicleExtras, `kr_options_${group}`, titleCaseLabel(group) ?? group, joined);
                }
              }
            }
          }
        }
        continue;
      }

      if (type === "equipment" || type === "options") {
        for (const item of itemsOf(section)) {
          const options = Array.isArray(item.options) ? item.options : [];
          for (const opt of options) {
            if (!opt || typeof opt !== "object" || Array.isArray(opt)) continue;
            const o = opt as Record<string, unknown>;
            const label = localizedText(o.name_translations) ?? str(o.name) ?? `Option ${o.id ?? ""}`;
            const value = localizedText(o.description_translations) ?? "Equipped";
            if (!label) continue;
            vehicleExtras.push({
              key: str(o.id) ?? label,
              label,
              value,
              observedAt: null,
            });
          }
        }
        continue;
      }

      if (type === "accidents" || type === "damages" || type === "insurance" || type === "claims") {
        for (const item of itemsOf(section)) {
          const date = dateOnly(item.date ?? item.event_date ?? item.occurred_at ?? item.created_at);
          const amount = num(
            item.amount
            ?? item.loss_amount
            ?? item.cost
            ?? item.vehicle_damage_claim_cost
            ?? item.claim_cost,
          );
          if (type === "insurance" || type === "claims") {
            insuranceClaims.push({
              date,
              type: str(item.type) ?? str(item.type_key) ?? localizedText(item.title) ?? "Claim",
              lossAmount: amount,
              description: localizedText(item.description) ?? localizedText(item.title) ?? str(item.source_label),
            });
          } else {
            accidents.push({
              date,
              description: localizedText(item.description) ?? localizedText(item.title),
              type: str(item.type) ?? str(item.type_key) ?? type,
              primaryDamage: localizedText(item.damage) ?? str(item.damage),
              odometerAtLoss: num(item.odometer ?? item.mileage),
              lossAmount: amount,
              currency: str(item.currency) ?? "USD",
            });
          }
        }
        continue;
      }

      if (type === "inspections" || type === "inspection") {
        for (const item of itemsOf(section)) {
          if (!listingVinMatchesReport(item, vinEarly)) continue;
          const inspDate = dateOnly(item.inspected_at ?? item.created_at);
          /** Inspection-local odo only — never the report-wide max (prices leak there). */
          let inspectionMileage: number | null = null;
          const snap =
            item.vehicle_snapshot && typeof item.vehicle_snapshot === "object" && !Array.isArray(item.vehicle_snapshot)
              ? (item.vehicle_snapshot as Record<string, unknown>)
              : null;
          if (snap) {
            make = make ?? str(snap.make) ?? str(snap.brand);
            model = model ?? str(snap.model);
            year = year ?? num(snap.year);
            bodyType = bodyType ?? str(snap.body_type);
            fuelType = fuelType ?? titleCaseLabel(str(snap.fuel)) ?? str(snap.fuel_type);
            transmission = transmission ?? titleCaseLabel(str(snap.transmission));
            color = color ?? str(snap.color);
            hp = hp ?? num(snap.hp);
            const engineSize = num(snap.engine_size);
            if (engineSize != null && !engine) engine = `${engineSize} cc`;
            const odoObj =
              snap.odometer && typeof snap.odometer === "object" && !Array.isArray(snap.odometer)
                ? (snap.odometer as Record<string, unknown>)
                : null;
            const snapOdo = plausibleOdometerKm(
              num(odoObj?.value ?? snap.odometer ?? snap.mileage_km ?? snap.mileage),
            );
            if (snapOdo != null) {
              inspectionMileage = snapOdo;
              if (odometer == null || snapOdo > odometer) odometer = snapOdo;
              if (inspDate) {
                mileageHistory.push({
                  date: inspDate,
                  odometer: snapOdo,
                  unit: str(odoObj?.unit) ?? "km",
                  source: "inspection",
                });
              }
            }
            const firstReg = dateOnly(snap.first_registered_at);
            if (firstReg && isPlausibleFirstRegistrationDate(firstReg, year)) {
              pushExtra(vehicleExtras, "first_registration", "First registration", firstReg, firstReg);
              registryHistory.push({
                date: firstReg,
                type: "first_registration",
                title: "First registration",
                subtitle: null,
              });
            }
            // Title-only snapshots (e.g. "G70") are model codes — don't invent a make.
            // WMI may already have set make; still accept the title as model.
            const title = str(snap.title);
            if (title) {
              const parsed = parseVehicleTitle(title);
              if (parsed.year != null) year = year ?? parsed.year;
              if (parsed.make && parsed.model) {
                make = make ?? parsed.make;
                model = model ?? parsed.model;
                trim = trim ?? parsed.trim;
              } else if (!model) {
                model = title;
              }
            }
          }

          // Inspection car photos → main gallery; PDFs stay under other documents.
          collectInspectionPhotosAndDocs(photos, photosHd, otherMedia, item);

          // Source claims: inspection findings stay in extras / registry — never invent
          // accident-history rows from panel/simple-repair notes (WMI country must not leak).
          const claims = Array.isArray(item.source_claims) ? item.source_claims : [];
          for (const c of claims) {
            if (!c || typeof c !== "object" || Array.isArray(c)) continue;
            const claim = c as Record<string, unknown>;
            const label = str(claim.source_label) ?? titleCaseLabel(str(claim.type_key)) ?? "Inspection claim";
            const desc = str(claim.description);
            if (!isActionableClaim(claim)) {
              pushExtra(
                vehicleExtras,
                str(claim.id) ?? `claim_clear_${label}`,
                label,
                isAbsentFinding(desc) ? "None recorded" : (str(claim.result_key) ?? "Clear"),
                inspDate,
              );
              continue;
            }
            pushExtra(
              vehicleExtras,
              str(claim.id) ?? `claim_${label}`,
              label,
              desc && !isPresentFinding(desc)
                ? simplifyInspectionAccidentDescription(label, desc)
                : "Recorded finding",
              inspDate,
            );
            registryHistory.push({
              date: inspDate,
              type: str(claim.type_key) ?? "inspection",
              title: label,
              subtitle: desc && !isPresentFinding(desc) ? desc : "Recorded finding",
            });
          }

          const checked = Array.isArray(item.checked_items) ? item.checked_items : [];
          let issueCount = 0;
          let okCount = 0;
          for (const c of checked) {
            if (!c || typeof c !== "object" || Array.isArray(c)) continue;
            const row = c as Record<string, unknown>;
            const result = str(row.result_key)?.toLowerCase();
            const rawLabel =
              str(row.part_label) ?? str(row.source_label) ?? str(row.part_key) ?? "Inspection item";
            // Never surface taxonomy keys (fender_rear_passenger) as the finding label.
            const label = isInspectionTaxonomyKey(rawLabel)
              ? normalizeRepairPartName(rawLabel)
              : rawLabel;
            const measurements = Array.isArray(row.measurements) ? row.measurements : [];
            for (const m of measurements) {
              if (!m || typeof m !== "object" || Array.isArray(m)) continue;
              const mm = m as Record<string, unknown>;
              const val = num(mm.value_number ?? mm.value);
              if (val == null) continue;
              const unit = str(mm.unit_key) ?? str(mm.unit) ?? "";
              const mLabel =
                str(mm.type_key)
                ?? str(mm.id)
                ?? label;
              pushExtra(
                vehicleExtras,
                str(mm.id) ?? `meas_${mLabel}`,
                titleCaseLabel(mLabel) ?? mLabel,
                unit ? `${val} ${unit}` : String(val),
                inspDate,
              );
              if (/odometer/i.test(str(mm.type_key) ?? "") || /odometer/i.test(str(mm.id) ?? "")) {
                const odoVal = plausibleOdometerKm(val);
                if (odoVal == null) continue;
                inspectionMileage = odoVal;
                if (odometer == null || odoVal > odometer) odometer = odoVal;
                if (inspDate) {
                  sawKoreanInspection = true;
                  mileageHistory.push({
                    date: inspDate,
                    odometer: odoVal,
                    unit: unit === "km" || unit === "mi" ? unit : "km",
                    source: "Korean inspection",
                  });
                }
              }
            }
            // Skip body-map taxonomy markers (fender_rear_passenger) — already in kr_parts_*.
            // Only keep free-text markers (Korean/English notes), never raw snake_case keys.
            const marker =
              str(row.visual_marker_label) ?? str(row.visual_marker_key) ?? str(row.marker_key);
            if (marker && !isInspectionTaxonomyKey(marker)) {
              const markerValue = translateKoToEn(translateRuToEn(marker));
              if (markerValue && !isInspectionTaxonomyKey(markerValue)) {
                pushExtra(
                  vehicleExtras,
                  `marker_${str(row.id) ?? label}`,
                  `${label} · marker`,
                  markerValue,
                  inspDate,
                );
              }
            }
            if (result === "ok" || result === "pass") {
              okCount += 1;
              continue;
            }
            if (result !== "issue" && result !== "fail") continue;
            issueCount += 1;
            const descRaw = str(row.description) ?? result ?? "issue";
            const desc = isInspectionTaxonomyKey(descRaw)
              ? normalizeRepairPartName(descRaw)
              : descRaw;
            const issueTypes = Array.isArray(row.issue_type_keys)
              ? row.issue_type_keys.map((x) => str(x)).filter(Boolean)
              : [];
            // Body-map / exterior panel damage → kr_parts_* for our diagram (merged, no dupes).
            if (isInspectionBodyDamageItem(row)) {
              // Prefer human part_label; fall back to expanded part_key (fender_rear_passenger → Rear Right Fender).
              const partCandidate =
                str(row.part_label) ?? str(row.part_key) ?? label;
              const partName = partCandidate
                ? (isInspectionTaxonomyKey(partCandidate)
                    ? normalizeRepairPartName(partCandidate)
                    : partCandidate)
                : null;
              if (partName) {
                pushRepairPartExtra(
                  vehicleExtras,
                  repairPartCategoryFromIssueTypes(issueTypes, desc),
                  partName,
                  inspDate,
                );
              }
            } else {
              pushExtra(vehicleExtras, str(row.id) ?? str(row.part_key) ?? label, label, desc, inspDate);
            }
            if (issueTypes.some((t) => /recall/i.test(t ?? "")) || /recall/i.test(label)) {
              const recallDesc = meaningfulRecallDescription(desc);
              // Skip date-only shells (provider often echoes the inspection date as description).
              if (!recallDesc && (!label || isDateOnlyProviderText(label) || /^recall$/i.test(label))) {
                continue;
              }
              recallHistory.push({
                date: inspDate,
                type: "recall",
                title: label && !isDateOnlyProviderText(label) ? label : "Recall",
                subtitle: recallDesc,
                details: [
                  ...(inspDate ? [{ label: "Date", value: inspDate }] : []),
                  ...(recallDesc ? [{ label: "Description", value: recallDesc }] : []),
                ],
              });
            }
          }

          const blocks = Array.isArray(item.inspection_blocks) ? item.inspection_blocks : [];
          for (const b of blocks) {
            if (!b || typeof b !== "object" || Array.isArray(b)) continue;
            const block = b as Record<string, unknown>;
            const blockKey = str(block.key) ?? str(block.id) ?? "block";
            pushExtra(
              vehicleExtras,
              `insp_block_${blockKey}`,
              titleCaseLabel(blockKey) ?? blockKey,
              titleCaseLabel(str(block.result_key)) ?? str(block.result_key),
              inspDate,
            );
          }

          const conclusions =
            item.conclusions && typeof item.conclusions === "object" && !Array.isArray(item.conclusions)
              ? (item.conclusions as Record<string, unknown>)
              : null;
          if (conclusions) {
            const score = str(conclusions.evaluation_score);
            const notesRaw = str(conclusions.notes);
            const notes = notesRaw
              ? formatInspectionConclusionNotes(notesRaw)
              : null;
            const overallKey = str(conclusions.overall_result_key);
            const overall = overallKey
              ? (titleCaseLabel(overallKey.replace(/_/g, " ")) ?? overallKey)
              : null;
            const accidentStatusKey = str(conclusions.accident_status_key);
            const accidentStatus = accidentStatusKey
              ? (titleCaseLabel(accidentStatusKey.replace(/_/g, " ")) ?? accidentStatusKey)
              : null;
            // Prefer cleaned notes; avoid appending raw "Issue" onto long inspection write-ups.
            const summaryParts = [score, notes].filter(Boolean);
            const notesAlreadyComplete =
              !!notes
              && (notes.length > 80
                || /[·•]/.test(notes)
                || (!!overall && new RegExp(`\\b${overall.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(notes)));
            if (overall && !notesAlreadyComplete) {
              summaryParts.push(overall);
            }
            pushExtra(
              vehicleExtras,
              "inspection_summary",
              "Inspection summary",
              summaryParts.join(" — ") || null,
              inspDate,
            );
            pushExtra(
              vehicleExtras,
              "inspection_accident_status",
              "Inspection accident status",
              accidentStatus,
              inspDate,
            );
          }

          if (inspDate && (issueCount > 0 || okCount > 0)) {
            serviceHistory.push({
              date: inspDate,
              mileage: inspectionMileage,
              title: "Vehicle inspection",
              description: `${okCount} passed · ${issueCount} issue${issueCount === 1 ? "" : "s"}`,
              details: detailsFromPairs([
                { label: "Passed checks", value: String(okCount) },
                { label: "Issues", value: String(issueCount) },
              ]),
            });
          }
        }
        continue;
      }

      if (type === "korean_insurance") {
        sawKoreanInsurance = true;
        for (const item of itemsOf(section)) {
          const koreaSection = str(item.korea_section)?.toLowerCase() ?? "";
          const data =
            item.data && typeof item.data === "object" && !Array.isArray(item.data)
              ? (item.data as Record<string, unknown>)
              : item;
          collectOtherMediaFromRecord(otherMedia, item, "korean_insurance");
          collectOtherMediaFromRecord(otherMedia, data, "korean_insurance");
          if (Array.isArray(data.items)) {
            for (const claim of data.items) {
              if (!claim || typeof claim !== "object" || Array.isArray(claim)) continue;
              collectOtherMediaFromRecord(otherMedia, claim as Record<string, unknown>, "korean_insurance");
            }
          }

          if (koreaSection === "car_info") {
            const krMake = str(data.brand) ?? str(data.make);
            const krModel = str(data.model);
            const krTrim = str(data.trim);
            const krEngine = str(data.engine);
            const krFuel = str(data.fuel);
            const krBody = str(data.body) ?? str(data.type);
            const krYear = num(data.year);
            krIdentity = {
              make: krMake,
              model: krModel,
              year: krYear,
              trim: krTrim,
              engine: krEngine,
              fuelType: krFuel,
              bodyType: krBody,
            };
            const reportVinEarly = meta?.vin?.trim().toUpperCase() || null;
            const applyKrIdentity =
              !reportVinEarly
              || /^K/i.test(reportVinEarly);
            // Never stamp KR identity/country onto US/EU WMI cars if source 68 attaches by mistake.
            if (applyKrIdentity) {
              make = krMake ?? make;
              model = krModel ?? model;
              trim = krTrim ?? trim;
              engine = krEngine ?? engine;
              fuelType = krFuel ?? fuelType;
              bodyType = krBody ?? bodyType;
              if (krYear != null) year = krYear;
              country = "KR";
            }
            pushExtra(vehicleExtras, "kr_trim_options", "Trim options", str(data.trim_options));
            const firstDate = dateOnly(data.first_date);
            if (firstDate) {
              vehicleExtras.push({
                key: "first_registration",
                label: "First registration",
                value: firstDate,
                observedAt: firstDate,
              });
            }
            continue;
          }

          if (koreaSection === "specifications") {
            for (const [k, v] of Object.entries(data)) {
              if (v === "0" || v === 0 || v === false || v == null || v === "") continue;
              const label = titleCaseLabel(k.replace(/_/g, " "));
              if (!label) continue;
              vehicleExtras.push({
                key: `kr_spec_${k}`,
                label,
                value: v === "1" || v === 1 || v === true ? "Yes" : String(v),
                observedAt: null,
              });
            }
            continue;
          }

          if (koreaSection === "usage_history") {
            koreanInsuranceStrong = true;
            for (const [k, v] of Object.entries(data)) {
              const yes =
                v === true
                || v === "1"
                || v === 1
                || (typeof v === "string" && /^(y|yes|true)$/i.test(v.trim()));
              const no =
                v === false
                || v === "0"
                || v === 0
                || (typeof v === "string" && /^(n|no|false)$/i.test(v.trim()));
              pushExtra(
                vehicleExtras,
                `kr_usage_${k}`,
                titleCaseLabel(k) ?? k,
                yes ? "Yes" : no ? "No" : String(v),
              );
              // Taxi + rental commercial use both feed the Taxi & Rental status card.
              if (/^rent$|taxi|rental|has_rent/i.test(k) && yes) isTaxi = true;
              if (/^rent$|taxi|rental|has_rent/i.test(k) && no && isTaxi == null) isTaxi = false;
            }
            continue;
          }

          if (koreaSection === "ownership") {
            koreanInsuranceStrong = true;
            const oc = num(data.owner_count);
            if (oc != null) ownerCount = ownerCount ?? oc;
            const meaningfulKrField = (v: unknown): string | null => {
              const s = str(v);
              if (!s) return null;
              // Provider often sends "-" placeholders for empty plate/usage.
              if (/^[-–—·.\s]+$/.test(s)) return null;
              return s;
            };
            const registrySeen = new Set(
              registryHistory
                .map((e) => `${e.date ?? ""}|${(e.title ?? "").trim().toLowerCase()}`)
                .filter((k) => !k.endsWith("|")),
            );
            const pushRegistryOnce = (entry: {
              date: string | null;
              type: string;
              title: string;
              subtitle: string | null;
            }) => {
              const key = `${entry.date ?? ""}|${entry.title.trim().toLowerCase()}`;
              if (registrySeen.has(key)) return;
              registrySeen.add(key);
              registryHistory.push(entry);
            };
            const changes = Array.isArray(data.owner_changes) ? data.owner_changes : [];
            for (const ch of changes) {
              if (!ch || typeof ch !== "object" || Array.isArray(ch)) continue;
              const row = ch as Record<string, unknown>;
              const d = dateOnly(row.date);
              const typ = str(row.type) ?? str(row.usage);
              const usageHint = [
                typ,
                meaningfulKrField(row.usage),
                meaningfulKrField(row.type),
              ].filter(Boolean).join(" ");
              // Korean registry ownership usage — rental/taxi → Taxi & Rental card.
              if (/taxi|택시/i.test(usageHint) || /rent|rental|렌트|대여|렌터카/i.test(usageHint)) {
                isTaxi = true;
              }
              ownerHistory.push({
                date: d,
                condition: typ,
                lotStatus: meaningfulKrField(row.number),
              });
              // Undated ownership rows are not timeline events — keep ownerHistory only.
              if (!d) continue;
              pushRegistryOnce({
                date: d,
                type: "ownership",
                title: typ ?? "Ownership change",
                subtitle: meaningfulKrField(row.number) ?? meaningfulKrField(row.usage),
              });
            }
            const numberChanges = Array.isArray(data.number_changes) ? data.number_changes : [];
            for (const ch of numberChanges) {
              if (!ch || typeof ch !== "object" || Array.isArray(ch)) continue;
              const row = ch as Record<string, unknown>;
              const d = dateOnly(row.date);
              const typ = str(row.type) ?? "Plate / registration change";
              const number = meaningfulKrField(row.number);
              const usage = meaningfulKrField(row.usage);
              if (number || usage) {
                pushExtra(vehicleExtras, `kr_number_${d ?? typ}`, typ, number ?? usage, d);
              }
              // Same day+title often appears in both owner_changes and number_changes.
              if (!d) continue;
              pushRegistryOnce({
                date: d,
                type: "registration",
                title: typ,
                subtitle: [number, usage].filter(Boolean).join(" · ") || null,
              });
            }
            if (!country) country = "KR";
            continue;
          }

          if (koreaSection === "special_conditions") {
            koreanInsuranceStrong = true;
            const flood =
              data.flood && typeof data.flood === "object" && !Array.isArray(data.flood)
                ? (data.flood as Record<string, unknown>)
                : null;
            const totalLoss =
              data.total_loss && typeof data.total_loss === "object" && !Array.isArray(data.total_loss)
                ? (data.total_loss as Record<string, unknown>)
                : null;
            const floodCount = num(flood?.count) ?? 0;
            const lossCount = num(totalLoss?.count) ?? 0;
            if (flood) isFlooded = floodCount > 0;
            // Ignore data.theft entirely — Carstat theft counts are not "currently stolen".
            // Don't clear Copart/IAAI salvage when Korea reports zero total-loss events.
            if (totalLoss) {
              if (lossCount > 0) isSalvage = true;
              else if (isSalvage == null) isSalvage = false;
            }
            const floodDate = dateOnly(flood?.date);
            const lossDate = dateOnly(totalLoss?.date);
            // Only surface positive safety hits — clear checks stay silent (flags already set).
            if (lossCount > 0) {
              pushExtra(vehicleExtras, "kr_total_loss", "Total loss", "Yes", lossDate);
              registryHistory.push({
                date: lossDate,
                type: "total_loss",
                title: "Total loss",
                subtitle: lossCount > 1 ? `${lossCount} records` : "Recorded",
              });
              accidents.push({
                date: lossDate,
                description: "Total loss recorded in Korean insurance history",
                type: "total_loss",
                country: "KR",
              });
            }
            if (floodCount > 0) {
              pushExtra(vehicleExtras, "kr_flood", "Flood", "Yes", floodDate);
              registryHistory.push({
                date: floodDate,
                type: "flood",
                title: "Flood damage",
                subtitle: floodCount > 1 ? `${floodCount} records` : "Recorded",
              });
              accidents.push({
                date: floodDate,
                description: "Flood / water damage recorded in Korean insurance history",
                type: "flood",
                country: "KR",
              });
            }
            continue;
          }

          if (koreaSection === "accidents_detail") {
            koreanInsuranceStrong = true;
            const items = Array.isArray(data.items) ? data.items : [];
            for (const claim of items) {
              if (!claim || typeof claim !== "object" || Array.isArray(claim)) continue;
              const c = claim as Record<string, unknown>;
              const claimDate = dateOnly(c.date);
              const cols = ["left", "center", "right"] as const;
              const partItems = Array.isArray(c.parts_description)
                ? c.parts_description.map((x) => str(x)).filter(Boolean)
                : [];
              const partsCountDesc = partItems.length
                ? `${partItems.length} repaired part${partItems.length === 1 ? "" : "s"}`
                : null;
              // Columns (left/center/right) are claim *legs* of one incident — keep claim
              // detail rows, but never emit multiple accident cards for the same day.
              type KrAccidentEntry = {
                type: string;
                paid: number | null;
                estimate: number | null;
                displayAmount: number | null;
                parts: number;
                labor: number;
                paint: number;
              };
              const typedEntries: KrAccidentEntry[] = [];
              const seenColKeys = new Set<string>();
              for (const col of cols) {
                const list = Array.isArray(c[col]) ? c[col] : [];
                for (const entry of list) {
                  if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
                  const e = entry as Record<string, unknown>;
                  // Important: paid=0 must NOT block estimate (?? only skips null/undefined).
                  const paidRaw = num(e.paid);
                  const estimateRaw = num(e.estimate) ?? num(e.estimated) ?? num(e.estimate_amount);
                  const paid = paidRaw != null && paidRaw > 0 ? paidRaw : null;
                  const estimate = estimateRaw != null && estimateRaw > 0 ? estimateRaw : null;
                  const p = num(e.parts) ?? 0;
                  const l = num(e.labor) ?? 0;
                  const pt = num(e.paint) ?? 0;
                  const mappedType = mapKoreanClaimType(e.type);
                  const hasTypeCode = str(e.type) != null && str(e.type) !== "";
                  if (paid == null && estimate == null && !p && !l && !pt && !hasTypeCode) continue;
                  const colKey = `${mappedType}|${paid ?? 0}|${estimate ?? 0}|${p}|${l}|${pt}`;
                  if (seenColKeys.has(colKey)) continue;
                  seenColKeys.add(colKey);
                  typedEntries.push({
                    type: mappedType,
                    paid,
                    estimate,
                    // Badge amount: insurance payment when paid; otherwise estimated repair cost.
                    displayAmount: paid ?? estimate,
                    parts: p,
                    labor: l,
                    paint: pt,
                  });
                }
              }

              /** Carstat column codes often leave ₩60–₩900 crumbs that render as $0/$1 — drop those. */
              const meaningfulBreakdown = (n: number): number | null =>
                Number.isFinite(n) && n >= 2_000 ? Math.round(n) : null;

              const buildEntryDesc = (te: KrAccidentEntry, includePartsList: boolean): string | null => {
                // Money lives on the badge / structured fields — description keeps part names only,
                // plus estimate text when both paid + estimate exist and differ.
                const bits = [
                  te.paid != null
                  && te.estimate != null
                  && te.estimate !== te.paid
                    ? `Estimated repair cost ${te.estimate.toLocaleString()} KRW`
                    : null,
                  includePartsList && partItems.length ? partItems.join("; ") : null,
                ].filter(Boolean);
                return bits.length ? bits.join(" · ") : null;
              };

              if (typedEntries.length > 0) {
                typedEntries.forEach((te, idx) => {
                  const claimDesc = buildEntryDesc(te, idx === 0);
                  const partCost = meaningfulBreakdown(te.parts);
                  const laborCost = meaningfulBreakdown(te.labor);
                  const paintingCost = meaningfulBreakdown(te.paint);
                  insuranceClaims.push({
                    date: claimDate,
                    type: te.type,
                    lossAmount: te.displayAmount,
                    partCost,
                    laborCost,
                    paintingCost,
                    description: claimDesc,
                  });
                });
                // One accident card per claim date (sum column legs).
                const totalDisplay = typedEntries.reduce((sum, te) => sum + (te.displayAmount ?? 0), 0);
                const partCostSum = typedEntries.reduce((sum, te) => sum + (meaningfulBreakdown(te.parts) ?? 0), 0);
                const laborCostSum = typedEntries.reduce((sum, te) => sum + (meaningfulBreakdown(te.labor) ?? 0), 0);
                const paintCostSum = typedEntries.reduce((sum, te) => sum + (meaningfulBreakdown(te.paint) ?? 0), 0);
                const partCost = partCostSum > 0 ? partCostSum : null;
                const laborCost = laborCostSum > 0 ? laborCostSum : null;
                const paintingCost = paintCostSum > 0 ? paintCostSum : null;
                const lossAmount = totalDisplay > 0
                  ? totalDisplay
                  : ((partCost || laborCost || paintingCost)
                    ? (partCost ?? 0) + (laborCost ?? 0) + (paintingCost ?? 0)
                    : null);
                const claimDesc = buildEntryDesc(typedEntries[0]!, true)
                  ?? partsCountDesc
                  ?? "Korean insurance accident";
                accidents.push({
                  date: claimDate,
                  description: claimDesc,
                  type: "insurance",
                  lossAmount,
                  partCost,
                  laborCost,
                  paintingCost,
                  currency: "KRW",
                  country: "KR",
                  severity: severityFromKoreanLoss(lossAmount),
                });
                const subtitle = typedEntries
                  .map((te) => buildEntryDesc(te, false))
                  .filter(Boolean)
                  .join(" · ")
                  || partsCountDesc
                  || (totalDisplay > 0 ? `${totalDisplay.toLocaleString()} KRW` : null);
                registryHistory.push({
                  date: claimDate,
                  type: "insurance",
                  title: "Insurance accident",
                  subtitle,
                  amount: totalDisplay > 0 ? `${totalDisplay.toLocaleString()} KRW` : null,
                });
              } else if (partItems.length) {
                // Parts-only row with no money columns — still surface as a claim stub.
                insuranceClaims.push({
                  date: claimDate,
                  type: "Insurance claim",
                  lossAmount: null,
                  partCost: null,
                  laborCost: null,
                  paintingCost: null,
                  description: partsCountDesc,
                });
                accidents.push({
                  date: claimDate,
                  description: partsCountDesc ?? "Korean insurance accident",
                  type: "insurance",
                  lossAmount: null,
                  currency: "KRW",
                  country: "KR",
                  severity: null,
                });
                registryHistory.push({
                  date: claimDate,
                  type: "insurance",
                  title: "Insurance accident",
                  subtitle: partsCountDesc,
                  amount: null,
                });
              }
            }

            const totals =
              data.totals && typeof data.totals === "object" && !Array.isArray(data.totals)
                ? (data.totals as Record<string, unknown>)
                : null;
            if (totals) {
              pushExtra(vehicleExtras, "kr_total_own_damage", "Total own damage", num(totals.my_damage) != null ? `${num(totals.my_damage)!.toLocaleString()} KRW` : null);
              pushExtra(vehicleExtras, "kr_total_other_damage", "Total other-party damage", num(totals.other_damage) != null ? `${num(totals.other_damage)!.toLocaleString()} KRW` : null);
            }

            const aggregate =
              data.aggregate && typeof data.aggregate === "object" && !Array.isArray(data.aggregate)
                ? (data.aggregate as Record<string, unknown>)
                : null;
            if (aggregate) {
              const cats =
                aggregate.parts_categories && typeof aggregate.parts_categories === "object" && !Array.isArray(aggregate.parts_categories)
                  ? (aggregate.parts_categories as Record<string, unknown>)
                  : null;
              if (cats) {
                for (const [cat, vals] of Object.entries(cats)) {
                  if (!Array.isArray(vals) || !vals.length) continue;
                  const category = repairPartCategoryFromIssueTypes([cat], cat);
                  for (const v of vals) {
                    const part = str(v);
                    if (!part) continue;
                    pushRepairPartExtra(vehicleExtras, category, part, null);
                  }
                }
              }
              const allParts = Array.isArray(aggregate.parts_description)
                ? aggregate.parts_description.map((x) => str(x)).filter(Boolean)
                : [];
              // Prefer category rows for the diagram; keep a short all-parts summary only when
              // no category rows were produced.
              const hasCategoryParts = vehicleExtras.some((e) => /^kr_parts_(paint|repair|replace|sheet_metal)$/.test(e.key ?? ""));
              if (allParts.length && !hasCategoryParts) {
                for (const part of allParts.slice(0, 20)) {
                  if (part) pushRepairPartExtra(vehicleExtras, "repair", part, null);
                }
              }
            }

            if (data.has_uninsured_period === true || data.has_uninsured_period === "true") {
              const period = str(data.uninsured_period_text) ?? "Yes";
              pushExtra(vehicleExtras, "kr_uninsured_period", "Uninsured period", period);
              // Prefer the period string as date so newest-first sort uses the range end
              // (e.g. 2025-12~2026-06 sorts above 2021 first registration).
              const periodDate = /^\d{4}-\d{2}/.test(period.trim()) ? period.trim() : null;
              registryHistory.push({
                date: periodDate,
                type: "no_insurance",
                title: "Uninsured period",
                subtitle: periodDate ? null : period,
              });
            }
            pushExtra(vehicleExtras, "kr_car_number", "Insurance plate", str(data.car_number));

            if (!country) country = "KR";
            marketCurrency = "KRW";
            continue;
          }

          if (koreaSection === "mileage") {
            koreanInsuranceStrong = true;
            const list = Array.isArray(data.list) ? data.list : [];
            for (const row of list) {
              if (!row || typeof row !== "object" || Array.isArray(row)) continue;
              const r = row as Record<string, unknown>;
              const mDate = dateOnly(r.date) ?? dateOnly(String(r.date_view ?? "").replace(/\//g, "-"));
              const mOdo = plausibleOdometerKm(parseKmish(r.km ?? r.odometer ?? r.mileage));
              if (mDate && mOdo != null) {
                mileageHistory.push({
                  date: mDate,
                  odometer: mOdo,
                  unit: "km",
                  source: str(r.source) ?? "Korean insurance",
                });
                if (odometer == null || mOdo > odometer) odometer = mOdo;
              }
            }
            const last =
              data.last && typeof data.last === "object" && !Array.isArray(data.last)
                ? (data.last as Record<string, unknown>)
                : null;
            if (last) {
              const mDate = dateOnly(last.date);
              const mOdo = plausibleOdometerKm(parseKmish(last.km));
              if (mDate && mOdo != null) {
                mileageHistory.push({
                  date: mDate,
                  odometer: mOdo,
                  unit: "km",
                  source: str(last.source) ?? "Korean insurance",
                });
                if (odometer == null || mOdo > odometer) odometer = mOdo;
              }
            }
            continue;
          }

          if (koreaSection === "price") {
            koreanInsuranceStrong = true;
            const rawPrice =
              typeof item.data === "string" || typeof item.data === "number"
                ? item.data
                : (data.range ?? data.price ?? data.value ?? data.display ?? null);
            const effective = parseKoreanPriceRange(rawPrice);
            if (effective) {
              estimateCandidates.push({ value: effective.avg, currency: "KRW", rank: 25 });
              marketCurrency = "KRW";
              pushExtra(
                vehicleExtras,
                "kr_market_price",
                "Korean market price",
                `${effective.display} (avg ${effective.avg.toLocaleString()} KRW)`,
              );
              pushExtra(vehicleExtras, "kr_market_price_low", "Market low", `${effective.low.toLocaleString()} KRW`);
              pushExtra(vehicleExtras, "kr_market_price_high", "Market high", `${effective.high.toLocaleString()} KRW`);
            } else if (typeof rawPrice === "string" && rawPrice.trim()) {
              pushExtra(vehicleExtras, "kr_market_price", "Korean market price", rawPrice);
            }
            continue;
          }

          if (koreaSection === "recall_campaigns") {
            koreanInsuranceStrong = true;
            const status = str(data.status) ?? str(item.status);
            const recallData = data.data ?? data.campaigns ?? data.items;
            if (Array.isArray(recallData)) {
              for (const row of recallData) {
                if (!row || typeof row !== "object" || Array.isArray(row)) continue;
                const r = row as Record<string, unknown>;
                const recallDate = dateOnly(r.date ?? r.recall_date ?? r.announced_at);
                const rawTitle = str(r.title) ?? str(r.name);
                const recallTitle =
                  rawTitle && !isDateOnlyProviderText(rawTitle) ? rawTitle : "Recall campaign";
                // Never fall back to API status ("done") or a date echo as Description.
                const recallDesc = meaningfulRecallDescription(
                  str(r.description),
                  str(r.detail),
                  str(r.defect),
                  str(r.summary),
                  status,
                );
                // Empty shells (date + "Recall" + Description repeating the date) are not useful —
                // a sibling campaign row usually carries the defect narrative.
                if (!recallDesc) continue;
                recallHistory.push({
                  date: recallDate,
                  type: "recall",
                  title: recallTitle,
                  subtitle: recallDesc,
                  mileage: parseKmish(r.mileage ?? r.km),
                  details: [
                    ...(recallDate ? [{ label: "Recall date", value: recallDate }] : []),
                    { label: "Description", value: recallDesc },
                  ],
                });
              }
            } else {
              pushExtra(
                vehicleExtras,
                "kr_recalls",
                "Recall campaigns",
                status === "done" && (recallData == null) ? "None recorded" : (status ?? "Unknown"),
              );
            }
            continue;
          }

          if (koreaSection === "export_declaration") {
            koreanInsuranceStrong = true;
            const exportData =
              data.data && typeof data.data === "object" && !Array.isArray(data.data)
                ? (data.data as Record<string, unknown>)
                : data;
            model = model ?? str(exportData.model_name);
            fuelType = fuelType ?? str(exportData.fuel_name);
            color = color ?? str(exportData.color_name);
            const expOdo = plausibleOdometerKm(
              parseKmish(exportData.mileage ?? exportData.km ?? exportData.odometer),
            );
            const exportDate = dateOnly(
              exportData.export_date
              ?? exportData.exported_at
              ?? exportData.declaration_date
              ?? exportData.exportDate
              ?? exportData.date,
            );
            if (expOdo != null) {
              if (odometer == null || expOdo > odometer) odometer = expOdo;
              // Date + km → always mirror onto the mileage timeline (insurance rows alone are not enough).
              if (exportDate) {
                mileageHistory.push({
                  date: exportDate,
                  odometer: expOdo,
                  unit: "km",
                  source: "Export declaration",
                });
              }
            }
            const firstReg = dateOnly(exportData.first_registration_date);
            if (firstReg && isPlausibleFirstRegistrationDate(firstReg, year)) {
              year = year ?? Number(firstReg.slice(0, 4));
              pushExtra(vehicleExtras, "first_registration", "First registration", firstReg, firstReg);
              registryHistory.push({
                date: firstReg,
                type: "first_registration",
                title: "First registration",
                subtitle: str(exportData.model_name),
              });
            }
            pushExtra(vehicleExtras, "kr_export_date", "Export date", exportDate, exportDate);
            if (expOdo != null) {
              pushExtra(
                vehicleExtras,
                "kr_export_mileage",
                "Export mileage",
                `${expOdo.toLocaleString()} km`,
                exportDate,
              );
            }
            if (exportDate) {
              const exportDetails: Array<{ label: string; value: string }> = [
                { label: "Date of occurrence", value: exportDate },
              ];
              if (expOdo != null) {
                exportDetails.push({ label: "Mileage", value: `${expOdo.toLocaleString()} km` });
              }
              registryHistory.push({
                date: exportDate,
                type: "export",
                title: "Export declaration",
                subtitle: expOdo != null ? `${expOdo.toLocaleString()} km` : null,
                mileage: expOdo,
                details: exportDetails,
              });
            }
            pushExtra(vehicleExtras, "kr_export_fuel", "Export fuel", str(exportData.fuel_name));
            pushExtra(vehicleExtras, "kr_export_color", "Export color", str(exportData.color_name));
            pushExtra(vehicleExtras, "kr_export_seats", "Seats", exportData.seats_count);
            pushExtra(vehicleExtras, "kr_export_engine", "Engine displacement", exportData.engine_displacement != null ? `${exportData.engine_displacement} cc` : null);
            const exportTotalLossDesc =
              exportData.is_total_loss === true
                ? (str(exportData.total_loss_description) ?? "Yes")
                : exportData.is_total_loss === false
                  ? "No"
                  : null;
            pushExtra(
              vehicleExtras,
              "kr_export_total_loss",
              "Export total loss",
              exportTotalLossDesc,
            );
            // Export declaration total-loss flag drives salvage / total-loss title (same as KR special_conditions).
            if (exportData.is_total_loss === true) {
              isSalvage = true;
              registryHistory.push({
                date: exportDate,
                type: "total_loss",
                title: "Total loss",
                subtitle: str(exportData.total_loss_description) ?? "Recorded on export declaration",
              });
              accidents.push({
                date: exportDate,
                description: "Total loss recorded on Korean export declaration",
                type: "total_loss",
                country: "KR",
              });
            } else if (exportData.is_total_loss === false && isSalvage == null) {
              isSalvage = false;
            }
            if (exportData.length != null || exportData.width != null || exportData.height != null) {
              pushExtra(
                vehicleExtras,
                "kr_export_dims",
                "Dimensions (L×W×H)",
                [exportData.length, exportData.width, exportData.height].filter((x) => x != null).join(" × ") + " mm",
              );
            }
            if (!country) country = "KR";
            continue;
          }

          if (koreaSection === "summary") {
            koreanInsuranceStrong = true;
            const oc = num(data.owner_count);
            if (oc != null) ownerCount = ownerCount ?? oc;
            const myDmg = num(data.my_damage_count) ?? 0;
            const otherDmg = num(data.other_damage_count) ?? 0;
            accidentCountHint = myDmg + otherDmg;
            isFlooded = isFlooded ?? ((num(data.flood) ?? 0) > 0);
            if ((num(data.total_loss) ?? 0) > 0) isSalvage = true;
            else if (isSalvage == null && data.total_loss != null) isSalvage = false;
            // Summary theft counts are not "currently stolen" — ignore for status.
            if ((num(data.total_loss) ?? 0) > 0) {
              pushExtra(vehicleExtras, "kr_summary_total_loss", "Total loss events", data.total_loss);
            }
            if ((num(data.theft) ?? 0) > 0) {
              pushExtra(vehicleExtras, "kr_summary_theft", "Theft history events", data.theft);
            }
            if ((num(data.flood) ?? 0) > 0) {
              pushExtra(vehicleExtras, "kr_summary_flood", "Flood events", data.flood);
            }
            pushExtra(vehicleExtras, "kr_summary_own_damage", "Own damage claims", myDmg > 0 ? `${myDmg} (${(num(data.my_damage_sum) ?? 0).toLocaleString()} KRW)` : "0");
            pushExtra(vehicleExtras, "kr_summary_other_damage", "Other-party claims", otherDmg > 0 ? `${otherDmg} (${(num(data.other_damage_sum) ?? 0).toLocaleString()} KRW)` : "0");
            pushExtra(vehicleExtras, "kr_summary_owners", "Owners", data.owner_count);
            pushExtra(vehicleExtras, "kr_summary_plate", "Registration number", str(data.registration_number));
            pushExtra(vehicleExtras, "kr_summary_report_date", "Insurance report date", dateOnly(data.report_date), dateOnly(data.report_date));
            if (!country) country = "KR";
            marketCurrency = marketCurrency ?? "KRW";
          }
        }
        continue;
      }

      if (type === "history") {
        for (const item of itemsOf(section)) {
          const snap =
            item.vehicle_snapshot && typeof item.vehicle_snapshot === "object" && !Array.isArray(item.vehicle_snapshot)
              ? (item.vehicle_snapshot as Record<string, unknown>)
              : null;
            if (snap) {
            make = make ?? str(snap.brand) ?? str(snap.make);
            model = model ?? str(snap.model);
            year = year ?? num(snap.year);
            trim = trim ?? str(snap.badge);
            bodyType = bodyType ?? str(snap.body_style);
            fuelType = fuelType ?? str(snap.fuel_type);
            transmission = transmission ?? str(snap.transmission);
            color = color ?? str(snap.color);
            const engCc = num(snap.engine_volume_cc);
            if (engCc != null && !engine) engine = `${engCc} cc`;
            const snapOdo = num(snap.mileage_km);
            const historySource =
              str((item.source as Record<string, unknown> | undefined)?.source_key)
              ?? str(snap.source_domain)
              ?? "history";
            if (snapOdo != null) {
              if (odometer == null || snapOdo > odometer) odometer = snapOdo;
              const checked = dateOnly(item.checked_at);
              if (checked) {
                sawHistoryMileage = true;
                mileageHistory.push({
                  date: checked,
                  odometer: snapOdo,
                  unit: "km",
                  source: historySource,
                });
              }
            }
            if (!make && str(snap.title)) {
              const parsed = parseVehicleTitle(str(snap.title));
              year = year ?? parsed.year;
              make = make ?? parsed.make;
              model = model ?? parsed.model;
              trim = trim ?? parsed.trim;
            }
            pushExtra(vehicleExtras, "history_body", "Body", str(snap.body_style));
            pushExtra(vehicleExtras, "history_color", "Color", str(snap.color));
            pushExtra(vehicleExtras, "history_fuel", "Fuel", str(snap.fuel_type));
            pushExtra(vehicleExtras, "history_transmission", "Transmission", str(snap.transmission));
            pushExtra(vehicleExtras, "history_engine", "Engine", engCc != null ? `${engCc} cc` : null);
            // Never surface History listing ID or History source domains.
          }

          const summary =
            item.summary && typeof item.summary === "object" && !Array.isArray(item.summary)
              ? (item.summary as Record<string, unknown>)
              : null;
          if (summary) {
            const oc = num(summary.owner_change_count);
            if (oc != null) ownerCount = ownerCount ?? oc;
          }

          const coverage =
            item.coverage && typeof item.coverage === "object" && !Array.isArray(item.coverage)
              ? (item.coverage as Record<string, unknown>)
              : null;
          if (coverage) {
            const completeness = titleCaseLabel(str(coverage.completeness_key));
            const start = dateOnly(coverage.period_start);
            const end = dateOnly(coverage.period_end);
            const sections = Array.isArray(coverage.section_keys)
              ? coverage.section_keys.map((x) => str(x)).filter(Boolean).join(", ")
              : null;
            pushExtra(
              vehicleExtras,
              "history_coverage",
              "History coverage",
              [completeness, start && end ? `${start} → ${end}` : null, sections].filter(Boolean).join(" · "),
              end,
            );
          }

          const limitations = Array.isArray(item.limitations) ? item.limitations : [];
          for (const lim of limitations) {
            if (!lim || typeof lim !== "object" || Array.isArray(lim)) continue;
            const row = lim as Record<string, unknown>;
            pushExtra(
              vehicleExtras,
              str(row.id) ?? "history_limitation",
              "History limitation",
              str(row.description) ?? titleCaseLabel(str(row.type_key)),
              dateOnly(item.checked_at),
            );
          }

          const checks = Array.isArray(item.checks) ? item.checks : [];
          for (const chk of checks) {
            if (!chk || typeof chk !== "object" || Array.isArray(chk)) continue;
            const c = chk as Record<string, unknown>;
            const id = str(c.id) ?? str(c.type_key) ?? "";
            const label =
              HISTORY_FIELD_LABELS[id]
              ?? str(c.source_label)
              ?? titleCaseLabel(str(c.type_key))
              ?? titleCaseLabel(id);
            if (!label) continue;
            const result = (str(c.result_key) ?? "").toLowerCase();
            const present = result === "present" || result === "yes" || result === "true";
            const absent = result === "not_present" || result === "absent" || result === "no" || result === "false";
            const isFlood = id === "flood_history" || id === "flood";
            const isTotalLoss = id === "total_loss_history" || id === "total_loss";
            const isTaxiUse =
              /rental_use|taxi|has_rent_use|^rent$/i.test(id)
              || /^(rental|taxi|rent)\b/i.test(label)
              || /렌트|대여|택시|렌터카/.test(label);

            // Drive report status cards from explicit present/absent — never invent timeline noise.
            if (isFlood) {
              if (present) isFlooded = true;
              else if (absent && isFlooded == null) isFlooded = false;
            }
            if (isTotalLoss) {
              if (present) isSalvage = true;
              else if (absent && isSalvage == null) isSalvage = false;
            }
            // Never set isStolen from history checks (no reliable "currently stolen" field).
            if (isTaxiUse) {
              if (present) isTaxi = true;
              else if (absent && isTaxi == null) isTaxi = false;
            }

            // Absent checks → silent (flags only). Present usage/flag checks stay in
            // vehicleExtras — never invent "Government / Special Usage · Present" timeline noise.
            if (!present) continue;

            const checkedAt = dateOnly(item.checked_at);
            // Prefer a numeric count from source_code when the check is a counter.
            const countFromCode = num(c.source_code);
            const extraValue =
              id === "accident_count" && countFromCode != null && countFromCode > 0
                ? String(countFromCode)
                : "Yes";
            pushExtra(vehicleExtras, id || label, label, extraValue, checkedAt);
            // Never invent total_loss / flood accidents dated to report checked_at —
            // that duplicates special_conditions / export rows with different dates.
          }

          const events = Array.isArray(item.events) ? item.events : [];
          for (const ev of events) {
            if (!ev || typeof ev !== "object" || Array.isArray(ev)) continue;
            const e = ev as Record<string, unknown>;
            const evDate = dateOnly(e.occurred_at ?? e.date);
            const typeKey = str(e.type_key) ?? "";
            const title = historyEventTitle(typeKey, str(e.source_label));
            const structuredDetails = refineHistoryEventDetails(
              title,
              typeKey,
              extractHistoryEventDetails(e.details),
            );
            const subtitle = formatHistoryDetailsSubtitle(structuredDetails);
            const isOwnerEvent =
              typeKey.includes("owner")
              || /ownership|transfer/i.test(title)
              || /ownership|transfer/i.test(typeKey);
            const isAccidentEvent =
              typeKey.includes("accident")
              || /accident|collision|damage/i.test(title)
              || /accident|collision|damage/i.test(typeKey);
            const isInsuranceEvent =
              typeKey.includes("insurance")
              || /insurance|claim/i.test(title);

            if (isOwnerEvent) {
              ownerHistory.push({
                date: evDate,
                condition: [title, subtitle].filter(Boolean).join(" · "),
              });
            }

            if (title) {
              const titleType = (() => {
                const lower = title.toLowerCase();
                if (/신차\s*출고|new car (delivery|shipment)/i.test(title)) return "new_car_delivery";
                if (/변경\s*등록|change registration|number_change|registration_change/i.test(title)) {
                  return "registration_change";
                }
                if (/자차\s*보험\s*미가입|보험\s*미가입|no car insurance|non[\s-]*insurance/i.test(title)) {
                  return "no_insurance";
                }
                if (/자동차\s*검사|검사\s*완료|종합\s*검사|정기\s*검사|정비|car inspection|periodic inspection|comprehensive inspection|maintenance\/?repair/i.test(title)) {
                  return "inspection";
                }
                if (/당사자|거래\s*이전|owner change|transfer of (ownership|transactions)|trader transaction/i.test(title)) {
                  return "owner_change";
                }
                if (/내차\s*피해|보험\s*처리|insurance processing/i.test(title)) return "insurance_event";
                if (/first registration/i.test(lower)) return "first_registration";
                return null;
              })();
              const registryType =
                isAccidentEvent ? "insurance"
                : isOwnerEvent || titleType === "owner_change" ? "owner_change"
                : titleType === "new_car_delivery" ? "new_car_delivery"
                : titleType === "no_insurance" ? "no_insurance"
                : titleType === "insurance_event" ? "insurance_event"
                : titleType === "registration_change"
                  || typeKey.includes("registration")
                  || typeKey.includes("number_change")
                  ? "registration_change"
                  : titleType === "inspection" || typeKey.includes("inspection")
                    ? "inspection"
                    : titleType === "first_registration" || typeKey.includes("first_registration")
                      ? "first_registration"
                      : typeKey || "event";
              const eventMileage = historyEventMileageKm(structuredDetails, subtitle, title);
              const skipImplausibleFirstReg =
                (registryType === "first_registration" || registryType === "delivery")
                && !!evDate
                && !isPlausibleFirstRegistrationDate(evDate, year);
              if (!skipImplausibleFirstReg) {
                registryHistory.push({
                  date: evDate,
                  type: registryType,
                  title,
                  subtitle,
                  mileage: eventMileage,
                  details: structuredDetails.length ? structuredDetails : undefined,
                  amount: (() => {
                    if (!isAccidentEvent) return null;
                    const { krw } = historyAccidentMoney(structuredDetails);
                    return krw != null ? `${krw.toLocaleString()} KRW` : null;
                  })(),
                });
              }
              if (
                eventMileage != null
                && evDate
                && !skipImplausibleFirstReg
                && registryType !== "new_car_delivery"
                && registryType !== "no_insurance"
                && registryType !== "registration_change"
                && registryType !== "insurance_event"
                && registryType !== "insurance"
              ) {
                mileageHistory.push({
                  date: evDate,
                  odometer: eventMileage,
                  unit: "km",
                  source: registryMileageTimelineSource(registryType, title),
                });
                if (odometer == null || eventMileage > odometer) odometer = eventMileage;
              }
            }

            if (isAccidentEvent) {
              const money = historyAccidentMoney(structuredDetails);
              // Component / part names on accident bags → body diagram (merge, no dupes).
              for (const d of structuredDetails) {
                if (!/components?/i.test(d.label)) continue;
                const parts = d.value.split(/[,;/|]+/).map((p) => p.trim()).filter((p) => p.length >= 2);
                const cat: RepairPartCategory = money.paint ? "paint" : "repair";
                for (const part of parts) {
                  if (BODY_PANEL_NAME_RE.test(part.toLowerCase()) || part.length >= 3) {
                    pushRepairPartExtra(vehicleExtras, cat, part, evDate);
                  }
                }
              }
              const moneyDesc =
                [
                  money.krw != null ? `Paid ${money.krw.toLocaleString()} KRW` : null,
                  money.paint ? "Paint work" : null,
                  money.labor ? "Labor" : null,
                  money.claimCount != null && money.claimCount > 0
                    ? `${money.claimCount} claim${money.claimCount === 1 ? "" : "s"}`
                    : null,
                ].filter(Boolean).join(" · ") || null;
              const fallbackDesc =
                structuredDetails
                  .filter((d) => !/claim count/i.test(d.label))
                  .map((d) => `${d.label}: ${d.value}`)
                  .join(" · ") || null;
              accidents.push({
                date: evDate,
                description: moneyDesc ?? fallbackDesc ?? title,
                type: "insurance",
                lossAmount: money.krw,
                currency: money.krw != null ? "KRW" : null,
                country: "KR",
                severity: severityFromKoreanLoss(money.krw),
              });
              insuranceClaims.push({
                date: evDate,
                type: title,
                lossAmount: money.krw,
                description: moneyDesc ?? fallbackDesc,
              });
            } else if (isInsuranceEvent) {
              insuranceClaims.push({
                date: evDate,
                type: title,
                description: subtitle,
              });
            }
          }
        }
        continue;
      }

      if (type === "mileage" || type === "odometer" || type === "mileage_history") {
        for (const item of itemsOf(section)) {
          const date = dateOnly(item.date ?? item.recorded_at ?? item.created_at);
          const odo = num(item.odometer ?? item.odometer_km ?? item.mileage ?? item.value);
          if (date && odo != null) {
            mileageHistory.push({
              date,
              odometer: odo,
              unit: str(item.unit) ?? "km",
              source: str(item.source) ?? "vhr",
            });
            if (odometer == null || odo > odometer) odometer = odo;
          }
        }
      }
    }
  }

  const vin = vinEarly;
  // WMI decode is manufacturing origin (1VW → USA, WDD → Germany). Catalog `country`
  // is the report market. Real Korean insurance / inspection dossiers win for ANY WMI
  // (US/EU imports sold in Korea). Weak source-68 car_info stubs on NA VINs stay WMI.
  const hasKoreanClaimEvidence =
    insuranceClaims.some((c) => {
      const ccy = String(c.currency ?? "").toUpperCase();
      return ccy === "KRW" || (typeof c.lossAmount === "number" && c.lossAmount > 0);
    })
    || accidents.some((a) => /^KR$/i.test(String(a.country ?? "")))
    || mileageHistory.some((m) =>
      /korean\s*(insurance|inspection)|export\s*declaration|car\s*insurance\s*company/i
        .test(String(m.source ?? "")),
    );
  const hasKoreanMarketEvidence =
    sawKoreanInspection
    || koreanInsuranceStrong
    || hasKoreanClaimEvidence
    || (sawKoreanInsurance && koreanVinEarly);
  if (hasKoreanMarketEvidence) {
    country = "KR";
  } else if (decodedCountry) {
    country = decodedCountry;
  }

  // Korean dossier accidents must never keep WMI plant country (e.g. Germany on a KR inspection).
  if (hasKoreanMarketEvidence || sawKoreanInsurance || sawKoreanInspection) {
    for (const a of accidents) {
      const blob = `${a.type ?? ""} ${a.description ?? ""} ${a.country ?? ""}`;
      if (
        /^KR$/i.test(String(a.country ?? ""))
        || /korean|inspection|insurance|total_loss|flood|theft/i.test(blob)
        || a.country == null
      ) {
        a.country = "KR";
      }
    }
  }

  // Korean insurance identity wins for Korean VINs / KR reports (amazing integrated merge).
  const koreanVin = koreanVinEarly;
  if (sawKoreanInsurance && krIdentity && (koreanVin || /korea|\bKR\b/i.test(String(country ?? decodedCountry ?? "")))) {
    make = krIdentity.make ?? make;
    model = krIdentity.model ?? model;
    if (krIdentity.year != null) year = krIdentity.year;
    trim = krIdentity.trim ?? trim;
    engine = krIdentity.engine ?? engine;
    fuelType = krIdentity.fuelType ?? fuelType;
    bodyType = krIdentity.bodyType ?? bodyType;
  }

  // One average per currency — never blend KRW millions into EUR/USD.
  for (const [cur, vals] of salePricesByCurrency) {
    const avg = averageNums(vals);
    if (avg == null) continue;
    const money = sanitizeMoney(avg, cur);
    estimateCandidates.push({ value: money.value, currency: money.currency, rank: 30 });
    pushExtra(
      vehicleExtras,
      `price_avg_${money.currency}`,
      "Average price",
      `${money.value.toLocaleString()} ${money.currency}`,
    );
  }

  // Prefer ACV → pre-accident → KR market avg → buy-now → price-history average.
  // For US/EU-origin cars, prefer USD/EUR valuations over later Encar KRW sales.
  const originLooksWestern = /united states|\busa?\b|canada|germany|france|italy|spain|united kingdom|\buk\b|japan|europe/i
    .test(String(decodedCountry ?? country ?? ""));
  const hardCurrency = estimateCandidates.filter((c) => {
    const ccy = c.currency.toUpperCase();
    return ccy === "USD" || ccy === "EUR" || ccy === "GBP";
  });
  const lastCur = (marketCurrency ?? "").toUpperCase();
  const sameCurrency = lastCur
    ? estimateCandidates.filter((c) => c.currency.toUpperCase() === lastCur)
    : [];
  const krwCurrency = estimateCandidates.filter((c) => c.currency.toUpperCase() === "KRW");
  const estimatePool =
    hasKoreanMarketEvidence && krwCurrency.length > 0
      ? krwCurrency
      : originLooksWestern && !hasKoreanMarketEvidence && hardCurrency.length > 0
        ? hardCurrency
        : sameCurrency.length > 0
          ? sameCurrency
          : hardCurrency.length > 0
            ? hardCurrency
            : estimateCandidates;
  estimatePool.sort((a, b) => a.rank - b.rank || b.value - a.value);
  const bestEstimate = estimatePool[0] ?? null;
  if (bestEstimate) {
    marketCurrency = bestEstimate.currency || marketCurrency;
  }

  // Align last auction price to the estimate currency when possible (cleaner market card).
  if (marketCurrency && auctionHistory.length) {
    const want = marketCurrency.toUpperCase();
    const match = [...auctionHistory]
      .filter((a) => (a.currency ?? "").toUpperCase() === want && (a.finalPrice ?? 0) > 0)
      .sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")));
    if (match[0]) {
      lastAuctionPrice = match[0].finalPrice ?? lastAuctionPrice;
      lastAuctionDate = match[0].date ?? lastAuctionDate;
    }
  }
  if (lastAuctionPrice != null && marketCurrency) {
    const aligned = sanitizeMoney(lastAuctionPrice, marketCurrency);
    lastAuctionPrice = aligned.value;
    marketCurrency = aligned.currency;
  }

  // Carstat free demos reuse unrelated auction photos (Jeep/Genesis on Honda VINs).
  const resolvedPhotos = resolveCarstatReportPhotos({
    photos: photos.slice(0, 24),
    photosHd: photosHd.slice(0, 24),
    make,
    model,
    illustrativeDemo,
  });

  // Final market hygiene: NA-origin cars must not keep Euro/KR pollution or mashup auctions.
  // Skip when this report is a real Korean market dossier (insurance / inspection).
  const naOrigin = isNorthAmericanCountry(decodedCountry ?? country) && !hasKoreanMarketEvidence;
  const koreanVinFinal = !!vin && /^K/i.test(vin);
  const hasRealAccidents = accidents.length > 0;
  const cleanedExtras = (naOrigin
    ? vehicleExtras.filter((extra) => {
      const label = (extra.label ?? "").toLowerCase();
      const value = (extra.value ?? "").toLowerCase();
      const key = (extra.key ?? "").toLowerCase();
      if (label.includes("emission") && isEuroEmissionValue(value)) return false;
      if (label.includes("co₂") || label === "co2" || label.includes("co2")) return false;
      if (/korean|korea|\bkr\b|own damage claims|other-party claims|trim options/i.test(`${label} ${key}`)) {
        return false;
      }
      if (/^kr_/.test(key)) return false;
      // KRW listing valuations mashed into USD pre-accident/ACV rows on US-origin cars.
      if (
        /\bkrw\b/.test(value)
        && /pre-accident|actual cash|estimated repair|price without tax/i.test(label)
      ) {
        return false;
      }
      return true;
    })
    : vehicleExtras
  ).filter((extra) => {
    // Inspection "완전무사고 / No Accident History" must not contradict insurance accidents.
    if (hasRealAccidents && isContradictoryNoAccidentExtra(extra)) return false;
    return true;
  });

  const cleanedService = serviceHistory.filter((row) => {
    const loc = String(row.location ?? "");
    if (isAuctionOrClassifiedMarketplace(loc) || isPlaygroundGenericMarketplace(loc)) return false;
    return true;
  });

  const cleanedAuctions = naOrigin && !koreanVin && !hasKoreanMarketEvidence
    ? auctionHistory.filter((row) => {
      const city = String(row.city ?? "");
      const state = String(row.state ?? "");
      const rowCountry = String(row.country ?? "");
      const usPlace = US_CITY_RE.test(city) || US_STATE_ABBR_RE.test(`${city} ${state}`);
      const euCountry = isEuropeanListingMarket(null, rowCountry);
      // Houston + Germany (or any US city + EU country) mashups.
      if (usPlace && euCountry) return false;
      // Any non-NA sale market on a US/Canada-origin VIN.
      if (isNonNorthAmericanSaleMarket(null, rowCountry, row.currency)) return false;
      return true;
    })
    : auctionHistory;

  // With Korean insurance (or preferred history miles), drop Archive Alpha/Beta listing
  // odometer rows — keep KR insurance / export / history / inspection readings only.
  const preferKrOrHistoryMileage =
    sawKoreanInsurance
    || sawHistoryMileage
    || mileageHistory.some((m) =>
      /korean\s*(insurance|inspection)|car\s*insurance\s*company|export\s*declaration/i
        .test(String(m.source ?? "")),
    );

  let cleanedMileage = mileageHistory.filter((row) => {
    const src = String(row.source ?? "");
    if (preferKrOrHistoryMileage) {
      const key = mileageRowKey(
        row.date ?? null,
        row.odometer ?? null,
        row.source ?? null,
      );
      if (archiveListingMileageKeys.has(key) || isArchiveListingMileageSource(src)) {
        return false;
      }
    }
    if (naOrigin && !koreanVin && !hasKoreanMarketEvidence) {
      if (/encar|korean|european\s*(marketplace|vehicle|auction)|mobile\.de|autoscout/i.test(src)) {
        return false;
      }
    }
    // Quarantine KRW-scale / age-impossible odo (never plot as mileage).
    if (plausibleOdometerKm(row.odometer) == null && (row.odometer ?? 0) > 0) {
      return false;
    }
    // Drop late "first registration" 1 km points that are outside model-year ±1
    // (KR re-registration mislabels → false mileage-manipulated).
    if (
      /(first|initial)\s*regist/i.test(src)
      && Number(row.odometer) === 1
      && !isPlausibleFirstRegistrationDate(row.date ?? null, year)
    ) {
      return false;
    }
    return true;
  });

  // Year may finalize after history ingest — scrub late first-reg registry/extras too.
  for (let i = registryHistory.length - 1; i >= 0; i--) {
    const ev = registryHistory[i]!;
    const type = String(ev.type ?? "").toLowerCase();
    const title = String(ev.title ?? "");
    const isFirstReg =
      type === "first_registration"
      || type === "delivery"
      || /first\s*regist|initial\s*regist/i.test(title);
    if (isFirstReg && ev.date && !isPlausibleFirstRegistrationDate(ev.date, year)) {
      registryHistory.splice(i, 1);
    }
  }
  for (let i = cleanedExtras.length - 1; i >= 0; i--) {
    const extra = cleanedExtras[i]!;
    const blob = `${extra.key ?? ""} ${extra.label ?? ""}`.toLowerCase();
    if (!/first_registration|first\s*regist|initial\s*regist/.test(blob)) continue;
    const value = String(extra.value ?? "");
    if (value && !isPlausibleFirstRegistrationDate(value.slice(0, 10), year)) {
      cleanedExtras.splice(i, 1);
    }
  }

  // Hero odometer = latest dated plausible reading among remaining rows (not global max).
  {
    const latest = latestPlausibleOdometer(cleanedMileage);
    if (latest != null) odometer = latest;
    else if (plausibleOdometerKm(odometer) == null) odometer = null;
  }

  // Scrub service rows that still carry a leaked global max / price-as-km.
  for (const row of serviceHistory) {
    if (row.mileage != null && plausibleOdometerKm(row.mileage) == null) {
      row.mileage = null;
    }
  }

  const cleanedClaims = !koreanVinFinal && naOrigin && !hasKoreanMarketEvidence
    ? insuranceClaims.filter((c) => {
      const currency = String(c.currency ?? "").toUpperCase();
      if (currency === "KRW") return false;
      const blob = `${c.type ?? ""} ${c.description ?? ""} ${c.lossAmount ?? ""}`;
      if (/korean|krw|₩|won\b|own damage|third party/i.test(blob)) return false;
      // Encar-scale KRW amounts left without currency on US cars.
      if (
        typeof c.lossAmount === "number"
        && c.lossAmount >= 100_000
        && (currency === "" || currency === "KRW")
      ) {
        return false;
      }
      return true;
    })
    : insuranceClaims;

  let cleanedAccidents = !koreanVinFinal && naOrigin && !hasKoreanMarketEvidence
    ? accidents.filter((a) => {
      if (/^KR$/i.test(String(a.country ?? ""))) return false;
      if (/korean insurance/i.test(String(a.description ?? ""))) return false;
      return true;
    })
    : accidents;

  // One total-loss / flood row each (Carstat repeats flags across sections).
  cleanedAccidents = collapseFlagEventRows(cleanedAccidents, "total_loss", "flood");
  // Collapse same-day insurance column legs / cross-section duplicates into one card.
  cleanedAccidents = dedupeAccidents(cleanedAccidents, year);
  const cleanedRegistry = collapseFlagEventRows(registryHistory, "total_loss", "flood");

  const report = {
    dataSource: "carstat_vhr" as const,
    make,
    model,
    year,
    trim,
    engine,
    transmission,
    fuelType: fuelType ? translateKoToEn(translateRuToEn(fuelType)) : fuelType,
    bodyType: bodyType ? translateKoToEn(translateRuToEn(bodyType)) : bodyType,
    color: color ? translateKoToEn(translateRuToEn(color)) : color,
    country,
    hp,
    cylinders,
    odometer,
    isFlooded,
    isSalvage,
    isTaxi,
    isStolen,
    ownerCount,
    photos: resolvedPhotos.photos,
    photosHd: resolvedPhotos.photosHd,
    ...(otherMedia.length > 0 ? { otherMedia: otherMedia.slice(0, 48) } : {}),
    mileageHistory: consolidateSameDayMileage(
      mergeUniqueByKey(cleanedMileage as Array<Record<string, unknown>>, (r) =>
        `${r.date}|${r.odometer}|${r.source ?? ""}`,
      ),
    ) as NormalizedVinData["mileageHistory"],
    auctionHistory: mergeUniqueByKey(cleanedAuctions as Array<Record<string, unknown>>, (r) =>
      `${r.date}|${r.finalPrice}|${r.city}|${r.lotStatus}`,
    ) as NormalizedVinData["auctionHistory"],
    accidents: cleanedAccidents as NormalizedVinData["accidents"],
    insuranceClaims: mergeUniqueByKey(cleanedClaims as Array<Record<string, unknown>>, (r) =>
      `${r.date}|${r.type}|${r.lossAmount}`,
    ) as NormalizedVinData["insuranceClaims"],
    ownerHistory: mergeUniqueByKey(ownerHistory as Array<Record<string, unknown>>, (r) =>
      `${r.date}|${r.condition}|${r.lotStatus ?? ""}`,
    ) as NormalizedVinData["ownerHistory"],
    serviceHistory: mergeUniqueByKey(cleanedService as Array<Record<string, unknown>>, (r) =>
      `${r.date}|${r.mileage}|${r.title ?? ""}`,
    ) as NormalizedVinData["serviceHistory"],
    recallHistory: mergeUniqueByKey(
      (recallHistory as Array<Record<string, unknown>>).filter((r) => {
        const subtitle = typeof r.subtitle === "string" ? r.subtitle : null;
        const title = typeof r.title === "string" ? r.title : null;
        // Final guard: never persist date-echo recall shells from any VHR path.
        if (subtitle && !isDateOnlyProviderText(subtitle) && !isRecallStatusToken(subtitle)) {
          return true;
        }
        const details = Array.isArray(r.details) ? r.details : [];
        const hasNarrative = details.some((row) => {
          if (!row || typeof row !== "object") return false;
          const d = row as { label?: unknown; value?: unknown };
          const value = typeof d.value === "string" ? d.value : null;
          if (!value || isDateOnlyProviderText(value) || isRecallStatusToken(value)) return false;
          const label = typeof d.label === "string" ? d.label : "";
          return !/date|일자|일시|post\s*date/i.test(label);
        });
        if (hasNarrative) return true;
        if (title && !isDateOnlyProviderText(title) && !/^(recall|recall campaign|manufacturer recall)$/i.test(title)) {
          return true;
        }
        return false;
      }),
      (r) => `${r.date}|${r.title}|${r.subtitle ?? ""}`,
    ) as NormalizedVinData["recallHistory"],
    registryHistory: mergeUniqueByKey((() => {
      // Single pass: drop theft rows (never shown for Carstat) without an extra copy first.
      const rows: typeof cleanedRegistry = [];
      let hasExportRegistry = false;
      for (let i = 0; i < cleanedRegistry.length; i++) {
        const r = cleanedRegistry[i]!;
        if (r.type === "theft") continue;
        rows.push(r);
        if (
          !hasExportRegistry
          && (r.type === "export" || /export\s*declaration|수출|экспорт/i.test(String(r.title ?? "")))
        ) {
          hasExportRegistry = true;
        }
      }
      if (!hasExportRegistry) {
        const exportMileage = mileageHistory.find((m) =>
          /export\s*declaration|export\s*date|\bexport\b|수출|экспорт/i.test(String(m.source ?? "")),
        );
        const exportDate = exportMileage?.date ? dateOnly(exportMileage.date) : null;
        if (exportDate) {
          const km = typeof exportMileage?.odometer === "number" ? exportMileage.odometer : null;
          rows.push({
            date: exportDate,
            type: "export",
            title: "Export declaration",
            subtitle: km != null ? `${km.toLocaleString()} km` : null,
            mileage: km,
          });
        }
      }
      return rows as Array<Record<string, unknown>>;
    })(), (r) =>
      `${r.date}|${r.type}|${r.title}|${r.subtitle ?? ""}`,
    ) as NormalizedVinData["registryHistory"],
    vehicleExtras: cleanedExtras.slice(0, 160),
    accidentCount: cleanedAccidents.length || accidentCountHint || null,
    marketData: {
      estimatedValue: bestEstimate?.value ?? null,
      currency: marketCurrency,
      lastAuctionPrice,
      lastAuctionDate,
    },
  };
  return translateNormalizedReportRuToEn(report) as NormalizedVinData;
}

/** True when VHR payload has enough structured fields for the normal report UI. */
export function hasStructuredVhrReport(data: unknown): boolean {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const d = data as Record<string, unknown>;
  if (d.dataSource !== "carstat_vhr") return false;
  if (typeof d.make === "string" && d.make.trim()) return true;
  if (typeof d.year === "number" && Number.isFinite(d.year)) return true;
  const arrays = [
    d.mileageHistory,
    d.auctionHistory,
    d.accidents,
    d.insuranceClaims,
    d.ownerHistory,
    d.registryHistory,
    d.serviceHistory,
    d.recallHistory,
    d.photos,
    d.vehicleExtras,
  ];
  return arrays.some((a) => Array.isArray(a) && a.length > 0);
}
