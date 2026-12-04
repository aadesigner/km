/**
 * Re-normalize stored Carstat VHR catalog rows from CDN json payloads.
 * Free when fed CDN jsonUrl bodies — no /reports buy / local-report.
 */
import {
  hasStructuredVhrReport,
  normalizeCarstatVhrJsonPayloads,
} from "./carstatVhrNormalize.js";
import { reconcileLockedOdometerData } from "./pendingVinCatalogPrep.js";

export const CARSTAT_VHR_CDN_RENORMALIZE_V1_MARKER =
  "one_shot:carstat_vhr_cdn_renormalize_v2";

const CARSTAT_VHR_DATA_SOURCE = "carstat_vhr";

/** Collect unique CDN JSON URLs still stored on the catalog payload. */
export function extractCatalogVhrJsonUrls(data: Record<string, unknown>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (raw: unknown) => {
    if (typeof raw !== "string") return;
    const u = raw.trim();
    if (!u || seen.has(u)) return;
    seen.add(u);
    out.push(u);
  };
  const list = Array.isArray(data.vhrReports) ? data.vhrReports : [];
  for (const row of list) {
    if (!row || typeof row !== "object" || Array.isArray(row)) continue;
    push((row as { jsonUrl?: unknown }).jsonUrl);
  }
  const single = data.vhrReport;
  if (single && typeof single === "object" && !Array.isArray(single)) {
    push((single as { jsonUrl?: unknown }).jsonUrl);
  }
  return out;
}

/** Compact fingerprint of fields the bugfixes change — skip DB write when identical. */
export function carstatVhrFixFingerprint(data: Record<string, unknown>): string {
  const photos = Array.isArray(data.photos) ? data.photos : [];
  const photosHd = Array.isArray(data.photosHd) ? data.photosHd : [];
  const accidents = Array.isArray(data.accidents) ? data.accidents : [];
  const mileageHistory = Array.isArray(data.mileageHistory) ? data.mileageHistory : [];
  const slimAccidents = accidents.map((a) => {
    if (!a || typeof a !== "object" || Array.isArray(a)) return null;
    const row = a as Record<string, unknown>;
    return {
      t: row.type ?? row.severity ?? null,
      d: row.date ?? null,
      title: row.title ?? null,
    };
  });
  const slimMileage = mileageHistory.map((m) => {
    if (!m || typeof m !== "object" || Array.isArray(m)) return null;
    const row = m as Record<string, unknown>;
    return {
      d: row.date ?? null,
      o: row.odometer ?? row.mileage ?? null,
    };
  });
  const registryHistory = Array.isArray(data.registryHistory) ? data.registryHistory : [];
  const slimRegistry = registryHistory.map((r) => {
    if (!r || typeof r !== "object" || Array.isArray(r)) return null;
    const row = r as Record<string, unknown>;
    return {
      d: row.date ?? null,
      t: row.type ?? null,
      title: row.title ?? null,
      o: row.mileage ?? null,
    };
  });
  return JSON.stringify({
    stolen: data.isStolen ?? null,
    odo: data.odometer ?? data.mileage ?? null,
    photos,
    photosHd,
    accidents: slimAccidents,
    mileage: slimMileage,
    registry: slimRegistry,
  });
}

export type RebuildCarstatVhrFromPayloadsResult =
  | { ok: true; data: Record<string, unknown>; changed: boolean; jsonCount: number }
  | { ok: false; reason: "empty_normalize" };

/**
 * Re-run normalize on already-fetched CDN JSON payloads; keep vhrReports meta
 * and admin odometer lock. Does not write to DB.
 */
export function rebuildCarstatVhrFromPayloads(
  vin: string,
  existing: Record<string, unknown>,
  payloads: unknown[],
): RebuildCarstatVhrFromPayloadsResult {
  if (!payloads.length) return { ok: false, reason: "empty_normalize" };

  const normalized = normalizeCarstatVhrJsonPayloads(payloads, {
    vin: vin.trim().toUpperCase(),
  }) as Record<string, unknown>;

  let rebuilt: Record<string, unknown> = {
    ...normalized,
    dataSource: CARSTAT_VHR_DATA_SOURCE,
  };

  // Keep original CDN pointers / source meta — never drop them on re-normalize.
  if (Array.isArray(existing.vhrReports) && existing.vhrReports.length > 0) {
    rebuilt.vhrReports = existing.vhrReports;
  }
  if (existing.vhrReport && typeof existing.vhrReport === "object") {
    rebuilt.vhrReport = existing.vhrReport;
  }

  if (!hasStructuredVhrReport(rebuilt)) {
    return { ok: false, reason: "empty_normalize" };
  }

  if (existing.odometerLocked === true) {
    const locked = Number(existing.odometer ?? existing.mileage);
    if (Number.isFinite(locked) && locked > 0) {
      rebuilt = reconcileLockedOdometerData(rebuilt, locked);
    } else {
      rebuilt.odometerLocked = true;
    }
  }

  const before = carstatVhrFixFingerprint(existing);
  const after = carstatVhrFixFingerprint(rebuilt);
  return {
    ok: true,
    data: rebuilt,
    changed: before !== after,
    jsonCount: payloads.length,
  };
}
