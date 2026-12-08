/**
 * Estimated Carstat / VHR API costs (EUR) for admin profit display.
 * Keep in sync with artifacts/kmcheck/src/lib/api-provider-fees.ts
 *
 * Schedule (EUR):
 * - Carstat local (normal): 0.50
 * - Carstat USA: 1.00
 * - VHR Korean Insurance (68): 2.50
 * - VHR all other buyable sources (Alpha 2, Beta 3, Inspections 4, History 5, …): 0.50 each
 * - GetCarAPI / manual / empty: 0
 *
 * Cache hits (fromCache) → €0 for that payment (no new provider burn).
 */

/** Carstat VHR Korean Insurance source — keep aligned with carstatVhrApi.VHR_KOREAN_INSURANCE_ID. */
const VHR_KOREAN_INSURANCE_SOURCE_ID = 68;

export const API_FEE_CARSTAT_LOCAL_EUR = 0.5;
export const API_FEE_CARSTAT_USA_EUR = 1.0;
export const API_FEE_VHR_DEFAULT_EUR = 0.5;
export const API_FEE_VHR_KOREAN_INSURANCE_EUR = 2.5;

export const API_FEE_FOOTNOTE =
  "API: Carstat €0.50 · USA €1 · VHR €0.50/source · KR insurance €2.50 (est.)";

export function roundMoneyCents(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export type LookupFeeInput = {
  providerName?: string | null;
  fromCache?: boolean | null;
  status?: string | null;
  data?: unknown;
};

function vhrSourceIds(data: Record<string, unknown>): number[] {
  const ids = new Set<number>();
  const list = Array.isArray(data.vhrReports) ? data.vhrReports : null;
  if (list?.length) {
    for (const row of list) {
      if (!row || typeof row !== "object" || Array.isArray(row)) continue;
      const id = Number((row as { sourceId?: unknown }).sourceId);
      if (Number.isFinite(id) && id > 0) ids.add(id);
    }
  }
  const single = data.vhrReport;
  if (single && typeof single === "object" && !Array.isArray(single)) {
    const id = Number((single as { sourceId?: unknown }).sourceId);
    if (Number.isFinite(id) && id > 0) ids.add(id);
  }
  return [...ids];
}

function feeForVhrSourceId(sourceId: number): number {
  if (sourceId === VHR_KOREAN_INSURANCE_SOURCE_ID) return API_FEE_VHR_KOREAN_INSURANCE_EUR;
  return API_FEE_VHR_DEFAULT_EUR;
}

/**
 * Estimate provider API cost burned to deliver this lookup.
 * Returns 0 for cache hits, pending stubs, and unknown/empty payloads.
 */
export function estimateApiFeeEurFromLookup(input: LookupFeeInput): number {
  if (input.fromCache === true) return 0;
  if (input.status && input.status !== "complete") return 0;

  const data =
    input.data && typeof input.data === "object" && !Array.isArray(input.data)
      ? (input.data as Record<string, unknown>)
      : null;
  if (!data) return 0;

  const dataSource = typeof data.dataSource === "string" ? data.dataSource.toLowerCase() : "";
  const provider = (input.providerName ?? "").toLowerCase();

  if (dataSource === "carstat_usa" || provider === "carstat_usa") {
    return roundMoneyCents(API_FEE_CARSTAT_USA_EUR);
  }

  if (dataSource === "carstat_vhr" || provider === "carstat_vhr") {
    const ids = vhrSourceIds(data);
    if (!ids.length) {
      // Structured VHR without report list — treat as one default source burn.
      return roundMoneyCents(API_FEE_VHR_DEFAULT_EUR);
    }
    let total = 0;
    for (const id of ids) total += feeForVhrSourceId(id);
    return roundMoneyCents(total);
  }

  if (dataSource === "getcarapi" || provider.includes("getcar")) {
    return 0;
  }

  // Classic Carstat local-report (no dataSource stamp).
  if (
    provider.includes("carstat")
    || data.lots != null
    || Array.isArray(data.mileageHistory)
    || Array.isArray(data.auctionHistory)
  ) {
    // Prefer not to charge bare decode-only / pending stubs.
    const hasBody =
      (typeof data.make === "string" && data.make.trim().length > 0)
      || (typeof data.year === "number" && Number.isFinite(data.year))
      || (Array.isArray(data.mileageHistory) && data.mileageHistory.length > 0)
      || (Array.isArray(data.auctionHistory) && data.auctionHistory.length > 0)
      || (Array.isArray(data.accidents) && data.accidents.length > 0)
      || (Array.isArray(data.photos) && data.photos.length > 0);
    if (hasBody && !provider.includes("manual")) {
      return roundMoneyCents(API_FEE_CARSTAT_LOCAL_EUR);
    }
  }

  return 0;
}

export function estimateNetProfitEur(input: {
  amount: number;
  processorFeeEur: number;
  apiFeeEur: number;
}): number {
  const amount = Number(input.amount) || 0;
  if (!(amount > 0)) return 0;
  return roundMoneyCents(
    Math.max(0, amount - (Number(input.processorFeeEur) || 0) - (Number(input.apiFeeEur) || 0)),
  );
}
