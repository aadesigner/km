/**
 * Batch + one-shot boot: re-normalize Carstat VHR catalog from free CDN jsonUrl.
 */
import { db, vinCatalogTable, systemLogsTable } from "@workspace/db";
import { and, eq, or, sql } from "drizzle-orm";
import {
  CARSTAT_VHR_CDN_RENORMALIZE_V1_MARKER,
  extractCatalogVhrJsonUrls,
  rebuildCarstatVhrFromPayloads,
} from "./carstatVhrCdnRenormalize.js";
import {
  CARSTAT_VHR_PROVIDER_NAME,
  fetchVhrJsonPayload,
  prepareVhrJsonPayloadForNormalize,
} from "./carstatVhrApi.js";
import {
  extractVinPhotoUrls,
  invalidateVinImageCache,
} from "./vinImageCache.js";
import {
  getCatalogVin,
  syncStampedCatalogToAllLookups,
  upsertVinCatalog,
} from "./vinService.js";
import { logger } from "./logger.js";

export type CarstatVhrCdnRenormalizeBatchOpts = {
  write: boolean;
  limit?: number;
  vin?: string;
  /** Max concurrent CDN VIN rebuilds (default 3). */
  concurrency?: number;
};

export type CarstatVhrCdnRenormalizeBatchResult = {
  scanned: number;
  changed: number;
  unchanged: number;
  skippedNoUrl: number;
  fetchFailed: number;
  emptyNormalize: number;
  lookupsSynced: number;
  samples: Array<{
    vin: string;
    photosBefore: number;
    photosAfter: number;
    accidentsBefore: number;
    accidentsAfter: number;
    odometerBefore: unknown;
    odometerAfter: unknown;
  }>;
};

const vhrCatalogWhere = or(
  eq(vinCatalogTable.providerName, CARSTAT_VHR_PROVIDER_NAME),
  sql`${vinCatalogTable.data}->>'dataSource' = 'carstat_vhr'`,
  sql`jsonb_typeof(${vinCatalogTable.data}->'vhrReports') = 'array'`,
);

function countArr(data: Record<string, unknown>, key: string): number {
  return Array.isArray(data[key]) ? (data[key] as unknown[]).length : 0;
}

async function mapPool<T>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<void>,
): Promise<void> {
  const n = Math.max(1, Math.min(concurrency, 8));
  let i = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const idx = i;
      i += 1;
      await fn(items[idx]!, idx);
    }
  });
  await Promise.all(workers);
}

/** Scan Carstat VHR catalog rows; optionally persist re-normalized payloads. */
export async function runCarstatVhrCdnRenormalizeBatch(
  opts: CarstatVhrCdnRenormalizeBatchOpts,
): Promise<CarstatVhrCdnRenormalizeBatchResult> {
  const onlyVin = opts.vin?.trim().toUpperCase() ?? "";
  const where = onlyVin
    ? and(eq(vinCatalogTable.vin, onlyVin), vhrCatalogWhere)
    : vhrCatalogWhere;

  let query = db
    .select({
      id: vinCatalogTable.id,
      vin: vinCatalogTable.vin,
      providerName: vinCatalogTable.providerName,
      data: vinCatalogTable.data,
    })
    .from(vinCatalogTable)
    .where(where);

  if (opts.limit != null && opts.limit > 0) {
    query = query.limit(opts.limit) as typeof query;
  }

  const rows = await query;
  const result: CarstatVhrCdnRenormalizeBatchResult = {
    scanned: rows.length,
    changed: 0,
    unchanged: 0,
    skippedNoUrl: 0,
    fetchFailed: 0,
    emptyNormalize: 0,
    lookupsSynced: 0,
    samples: [],
  };

  type Outcome =
    | { kind: "skippedNoUrl" }
    | { kind: "fetchFailed" }
    | { kind: "emptyNormalize" }
    | { kind: "unchanged" }
    | {
        kind: "changed";
        sample: CarstatVhrCdnRenormalizeBatchResult["samples"][number];
        lookupsSynced: number;
      };

  const outcomes: Outcome[] = new Array(rows.length);
  const concurrency = opts.concurrency ?? 3;

  await mapPool(rows, concurrency, async (row, idx) => {
    const existing =
      row.data && typeof row.data === "object" && !Array.isArray(row.data)
        ? (row.data as Record<string, unknown>)
        : {};

    const urls = extractCatalogVhrJsonUrls(existing);
    if (!urls.length) {
      outcomes[idx] = { kind: "skippedNoUrl" };
      return;
    }

    const payloads: unknown[] = [];
    for (const url of urls) {
      const raw = await fetchVhrJsonPayload(url);
      if (raw == null) continue;
      payloads.push(prepareVhrJsonPayloadForNormalize(raw));
    }
    if (!payloads.length) {
      outcomes[idx] = { kind: "fetchFailed" };
      return;
    }

    const rebuilt = rebuildCarstatVhrFromPayloads(row.vin, existing, payloads);
    if (!rebuilt.ok) {
      outcomes[idx] = { kind: "emptyNormalize" };
      return;
    }

    if (!rebuilt.changed) {
      outcomes[idx] = { kind: "unchanged" };
      return;
    }

    const sample = {
      vin: row.vin,
      photosBefore: countArr(existing, "photos"),
      photosAfter: countArr(rebuilt.data, "photos"),
      accidentsBefore: countArr(existing, "accidents"),
      accidentsAfter: countArr(rebuilt.data, "accidents"),
      odometerBefore: existing.odometer ?? existing.mileage ?? null,
      odometerAfter: rebuilt.data.odometer ?? rebuilt.data.mileage ?? null,
    };

    let lookupsSynced = 0;
    if (opts.write) {
      const oldPhotos = extractVinPhotoUrls(existing);
      const provider = row.providerName?.trim() || CARSTAT_VHR_PROVIDER_NAME;
      await upsertVinCatalog(row.vin, provider, rebuilt.data);
      const entry = await getCatalogVin(row.vin);
      if (entry?.data && typeof entry.data === "object") {
        const stamped = entry.data as Record<string, unknown>;
        await syncStampedCatalogToAllLookups(row.vin, stamped, new Date());
        lookupsSynced = 1;
        await invalidateVinImageCache([
          ...oldPhotos,
          ...extractVinPhotoUrls(stamped),
        ]);
      }
    }

    outcomes[idx] = { kind: "changed", sample, lookupsSynced };
  });

  for (const outcome of outcomes) {
    if (!outcome) continue;
    if (outcome.kind === "skippedNoUrl") result.skippedNoUrl += 1;
    else if (outcome.kind === "fetchFailed") result.fetchFailed += 1;
    else if (outcome.kind === "emptyNormalize") result.emptyNormalize += 1;
    else if (outcome.kind === "unchanged") result.unchanged += 1;
    else {
      result.changed += 1;
      result.lookupsSynced += outcome.lookupsSynced;
      if (result.samples.length < 25) result.samples.push(outcome.sample);
    }
  }

  return result;
}

/**
 * First production boot after deploy: re-normalize Carstat VHR from CDN once.
 * Safe to call every start — no-ops after the marker row exists.
 */
export async function runOneShotCarstatVhrCdnRenormalizeOnBoot(): Promise<CarstatVhrCdnRenormalizeBatchResult | null> {
  const [existing] = await db
    .select({ id: systemLogsTable.id })
    .from(systemLogsTable)
    .where(eq(systemLogsTable.message, CARSTAT_VHR_CDN_RENORMALIZE_V1_MARKER))
    .limit(1);

  if (existing) {
    logger.info("Carstat VHR CDN re-normalize v1 already applied — skip");
    return null;
  }

  logger.info("Starting one-shot Carstat VHR CDN re-normalize v1…");
  const summary = await runCarstatVhrCdnRenormalizeBatch({
    write: true,
    concurrency: 3,
  });

  await db.insert(systemLogsTable).values({
    level: "info",
    message: CARSTAT_VHR_CDN_RENORMALIZE_V1_MARKER,
    context: JSON.stringify({
      scanned: summary.scanned,
      changed: summary.changed,
      unchanged: summary.unchanged,
      skippedNoUrl: summary.skippedNoUrl,
      fetchFailed: summary.fetchFailed,
      emptyNormalize: summary.emptyNormalize,
      lookupsSynced: summary.lookupsSynced,
      samples: summary.samples,
      at: new Date().toISOString(),
    }),
  });

  logger.info(
    {
      scanned: summary.scanned,
      changed: summary.changed,
      skippedNoUrl: summary.skippedNoUrl,
      fetchFailed: summary.fetchFailed,
    },
    "Carstat VHR CDN re-normalize v1 complete",
  );

  return summary;
}
