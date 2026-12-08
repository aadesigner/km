/**
 * One-shot boot job: patch catalog + lookups for WDDHF0CB8EA891631 KR insurance
 * without calling Carstat / CDN.
 */
import { db, vinCatalogTable, vinLookupsTable, systemLogsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import {
  WDDHF0CB8EA891631_KR_INSURANCE_REPAIR_V1_MARKER,
  WDDHF0CB8EA891631_VIN,
  repairWddhf0cb8ea891631KrInsurance,
} from "./wddhf0cb8ea891631KrInsuranceRepair.js";
import { logger } from "./logger.js";

export type WddKrInsuranceRepairBatchResult = {
  catalogScanned: number;
  catalogChanged: number;
  lookupsPatched: number;
  claimsAfter: number;
};

export async function runWddhf0cb8ea891631KrInsuranceRepairBatch(
  opts: { write: boolean },
): Promise<WddKrInsuranceRepairBatchResult> {
  const vin = WDDHF0CB8EA891631_VIN;
  const result: WddKrInsuranceRepairBatchResult = {
    catalogScanned: 0,
    catalogChanged: 0,
    lookupsPatched: 0,
    claimsAfter: 0,
  };

  const catalogRows = await db
    .select({
      id: vinCatalogTable.id,
      data: vinCatalogTable.data,
    })
    .from(vinCatalogTable)
    .where(eq(vinCatalogTable.vin, vin));

  for (const row of catalogRows) {
    result.catalogScanned += 1;
    const data =
      row.data && typeof row.data === "object" && !Array.isArray(row.data)
        ? (row.data as Record<string, unknown>)
        : {};
    const patched = repairWddhf0cb8ea891631KrInsurance(data);
    result.claimsAfter = patched.claimsAfter;
    if (!patched.changed) continue;
    result.catalogChanged += 1;
    if (!opts.write) continue;
    await db
      .update(vinCatalogTable)
      .set({ data: patched.data, updatedAt: new Date() })
      .where(eq(vinCatalogTable.id, row.id));
  }

  const lookupRows = await db
    .select({
      id: vinLookupsTable.id,
      data: vinLookupsTable.data,
    })
    .from(vinLookupsTable)
    .where(eq(vinLookupsTable.vin, vin));

  for (const lookup of lookupRows) {
    const ld =
      lookup.data && typeof lookup.data === "object" && !Array.isArray(lookup.data)
        ? (lookup.data as Record<string, unknown>)
        : {};
    const patched = repairWddhf0cb8ea891631KrInsurance(ld);
    result.claimsAfter = patched.claimsAfter;
    if (!patched.changed) continue;
    if (!opts.write) continue;
    await db
      .update(vinLookupsTable)
      .set({ data: patched.data, updatedAt: new Date() })
      .where(eq(vinLookupsTable.id, lookup.id));
    result.lookupsPatched += 1;
  }

  return result;
}

export async function runOneShotWddhf0cb8ea891631KrInsuranceRepairOnBoot(): Promise<WddKrInsuranceRepairBatchResult | null> {
  const [existing] = await db
    .select({ id: systemLogsTable.id })
    .from(systemLogsTable)
    .where(eq(systemLogsTable.message, WDDHF0CB8EA891631_KR_INSURANCE_REPAIR_V1_MARKER))
    .limit(1);

  if (existing) {
    logger.info({ vin: WDDHF0CB8EA891631_VIN }, "WDD KR insurance repair v1 already applied — skip");
    return null;
  }

  logger.info({ vin: WDDHF0CB8EA891631_VIN }, "Starting one-shot WDD KR insurance repair v1…");
  const summary = await runWddhf0cb8ea891631KrInsuranceRepairBatch({ write: true });

  await db.insert(systemLogsTable).values({
    level: "info",
    message: WDDHF0CB8EA891631_KR_INSURANCE_REPAIR_V1_MARKER,
    context: JSON.stringify({
      vin: WDDHF0CB8EA891631_VIN,
      ...summary,
      at: new Date().toISOString(),
    }),
  });

  logger.info(
    { vin: WDDHF0CB8EA891631_VIN, ...summary },
    "WDD KR insurance repair v1 complete",
  );

  return summary;
}
