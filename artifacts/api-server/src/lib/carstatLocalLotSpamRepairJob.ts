/**
 * DB batch for Carstat local lot-spam repair.
 * Manual script only — intentionally NOT wired to API boot.
 */
import { db, vinCatalogTable, vinLookupsTable } from "@workspace/db";
import { and, eq, or, sql } from "drizzle-orm";
import {
  ACCIDENT_SPAM_COUNT_THRESHOLD,
  AUCTION_ACCIDENT_SPAM_THRESHOLD,
  isProtectedApiVinReport,
  repairCarstatLocalLotSpamData,
} from "./carstatLocalLotSpamRepair.js";

export type CarstatLocalLotSpamRepairBatchOpts = {
  write: boolean;
  limit?: number;
  vin?: string;
};

export type CarstatLocalLotSpamRepairBatchResult = {
  scanned: number;
  eligible: number;
  changed: number;
  skippedProtected: number;
  lookupsPatched: number;
  samples: Array<{
    vin: string;
    providerName: string | null;
    reasons: string[];
    accidentsBefore: number;
    accidentsAfter: number;
  }>;
};

/**
 * Candidate SQL — high accident counts / auction-type spam.
 * Final protect + eligibility still runs in JS (never trust SQL alone).
 */
const candidateWhere = and(
  // Never pull known API artifact rows into the scan set.
  sql`coalesce(${vinCatalogTable.data}->>'dataSource', '') not in ('carstat_vhr', 'carstat_usa', 'getcarapi')`,
  sql`not (jsonb_typeof(${vinCatalogTable.data}->'vhrReports') = 'array' and jsonb_array_length(${vinCatalogTable.data}->'vhrReports') > 0)`,
  or(
    sql`coalesce((${vinCatalogTable.data}->>'accidentCount')::numeric, 0) >= ${ACCIDENT_SPAM_COUNT_THRESHOLD}`,
    sql`(jsonb_typeof(${vinCatalogTable.data}->'accidents') = 'array' and jsonb_array_length(${vinCatalogTable.data}->'accidents') >= ${ACCIDENT_SPAM_COUNT_THRESHOLD})`,
    // Auction-typed accidents (lot spam) — jsonb path filter is approximate; JS confirms.
    sql`(jsonb_typeof(${vinCatalogTable.data}->'accidents') = 'array' and jsonb_array_length(${vinCatalogTable.data}->'accidents') >= ${AUCTION_ACCIDENT_SPAM_THRESHOLD})`,
    // KR rows that still have auction accidents or mixed photo hosts (JS confirms).
    sql`lower(coalesce(${vinCatalogTable.data}->>'country', '')) in ('kr', 'korea', 'south korea')`,
  ),
);

export async function runCarstatLocalLotSpamRepairBatch(
  opts: CarstatLocalLotSpamRepairBatchOpts,
): Promise<CarstatLocalLotSpamRepairBatchResult> {
  const onlyVin = opts.vin?.trim().toUpperCase() ?? "";
  const where = onlyVin
    ? and(eq(vinCatalogTable.vin, onlyVin), candidateWhere)
    : candidateWhere;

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
  const result: CarstatLocalLotSpamRepairBatchResult = {
    scanned: 0,
    eligible: 0,
    changed: 0,
    skippedProtected: 0,
    lookupsPatched: 0,
    samples: [],
  };

  for (const row of rows) {
    result.scanned += 1;
    const data =
      row.data && typeof row.data === "object" && !Array.isArray(row.data)
        ? (row.data as Record<string, unknown>)
        : {};

    if (isProtectedApiVinReport(data, row.providerName)) {
      result.skippedProtected += 1;
      continue;
    }

    const repaired = repairCarstatLocalLotSpamData(data, row.providerName);
    if (repaired.skippedProtected) {
      result.skippedProtected += 1;
      continue;
    }
    if (!repaired.eligible) continue;

    result.eligible += 1;
    if (!repaired.changed) continue;

    result.changed += 1;
    if (result.samples.length < 40) {
      result.samples.push({
        vin: row.vin,
        providerName: row.providerName,
        reasons: repaired.stats.reasons,
        accidentsBefore: repaired.stats.accidentsBefore,
        accidentsAfter: repaired.stats.accidentsAfter,
      });
    }

    if (!opts.write) continue;

    await db
      .update(vinCatalogTable)
      .set({ data: repaired.data, updatedAt: new Date() })
      .where(eq(vinCatalogTable.id, row.id));

    const lookupRows = await db
      .select({
        id: vinLookupsTable.id,
        data: vinLookupsTable.data,
        providerName: vinLookupsTable.providerName,
      })
      .from(vinLookupsTable)
      .where(eq(vinLookupsTable.vin, row.vin));

    for (const lookup of lookupRows) {
      const ld =
        lookup.data && typeof lookup.data === "object" && !Array.isArray(lookup.data)
          ? (lookup.data as Record<string, unknown>)
          : {};
      if (isProtectedApiVinReport(ld, lookup.providerName ?? row.providerName)) continue;
      const wipedLookup = repairCarstatLocalLotSpamData(ld, lookup.providerName ?? row.providerName);
      if (!wipedLookup.changed) continue;
      await db
        .update(vinLookupsTable)
        .set({ data: wipedLookup.data, updatedAt: new Date() })
        .where(eq(vinLookupsTable.id, lookup.id));
      result.lookupsPatched += 1;
    }
  }

  return result;
}
