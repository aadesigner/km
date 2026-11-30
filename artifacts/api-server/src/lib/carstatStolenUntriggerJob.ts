/**
 * DB batch + one-shot boot: clear isStolen on all Carstat catalog + lookup rows.
 */
import { db, vinCatalogTable, vinLookupsTable, systemLogsTable } from "@workspace/db";
import { and, eq, or, sql } from "drizzle-orm";
import {
  CARSTAT_STOLEN_UNTRIGGER_V1_MARKER,
  isCarstatSourcedReport,
  untriggerCarstatStolen,
} from "./carstatStolenUntrigger.js";
import { logger } from "./logger.js";

export type CarstatStolenUntriggerBatchOpts = {
  write: boolean;
  limit?: number;
  vin?: string;
};

export type CarstatStolenUntriggerBatchResult = {
  scanned: number;
  changed: number;
  clearedStolen: number;
  lookupsPatched: number;
  samples: string[];
};

/** Carstat rows currently flagged stolen — avoid scanning GetCar / clean rows. */
const carstatStolenWhere = and(
  sql`(${vinCatalogTable.data}->>'isStolen') = 'true'`,
  or(
    sql`lower(coalesce(${vinCatalogTable.providerName}, '')) like '%carstat%'`,
    sql`${vinCatalogTable.data}->>'dataSource' in ('carstat_vhr', 'carstat_usa')`,
    sql`jsonb_typeof(${vinCatalogTable.data}->'vhrReports') = 'array'`,
  ),
);

export async function runCarstatStolenUntriggerBatch(
  opts: CarstatStolenUntriggerBatchOpts,
): Promise<CarstatStolenUntriggerBatchResult> {
  const onlyVin = opts.vin?.trim().toUpperCase() ?? "";
  const where = onlyVin
    ? and(eq(vinCatalogTable.vin, onlyVin), carstatStolenWhere)
    : carstatStolenWhere;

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
  const result: CarstatStolenUntriggerBatchResult = {
    scanned: 0,
    changed: 0,
    clearedStolen: 0,
    lookupsPatched: 0,
    samples: [],
  };

  for (const row of rows) {
    result.scanned += 1;
    const data =
      row.data && typeof row.data === "object" && !Array.isArray(row.data)
        ? (row.data as Record<string, unknown>)
        : {};

    if (!isCarstatSourcedReport(data, row.providerName)) {
      // isStolen=true alone matched SQL but isn't Carstat — skip (e.g. GetCar).
      continue;
    }

    const wiped = untriggerCarstatStolen(data);
    if (!wiped.changed) continue;

    result.changed += 1;
    result.clearedStolen += 1;
    if (result.samples.length < 40) result.samples.push(row.vin);

    if (!opts.write) continue;

    await db
      .update(vinCatalogTable)
      .set({ data: wiped.data, updatedAt: new Date() })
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
      if (!isCarstatSourcedReport(ld, lookup.providerName ?? row.providerName)) continue;
      const wipedLookup = untriggerCarstatStolen(ld);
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

export async function runOneShotCarstatStolenUntriggerOnBoot(): Promise<CarstatStolenUntriggerBatchResult | null> {
  const [existing] = await db
    .select({ id: systemLogsTable.id })
    .from(systemLogsTable)
    .where(eq(systemLogsTable.message, CARSTAT_STOLEN_UNTRIGGER_V1_MARKER))
    .limit(1);

  if (existing) {
    logger.info("Carstat stolen untrigger v1 already applied — skip");
    return null;
  }

  logger.info("Starting one-shot Carstat stolen untrigger v1…");
  const summary = await runCarstatStolenUntriggerBatch({ write: true });

  await db.insert(systemLogsTable).values({
    level: "info",
    message: CARSTAT_STOLEN_UNTRIGGER_V1_MARKER,
    context: JSON.stringify({
      scanned: summary.scanned,
      changed: summary.changed,
      clearedStolen: summary.clearedStolen,
      lookupsPatched: summary.lookupsPatched,
      samples: summary.samples,
      at: new Date().toISOString(),
    }),
  });

  logger.info(
    {
      scanned: summary.scanned,
      changed: summary.changed,
      clearedStolen: summary.clearedStolen,
      lookupsPatched: summary.lookupsPatched,
    },
    "Carstat stolen untrigger v1 complete",
  );

  return summary;
}
