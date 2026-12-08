/**
 * Manual one-off: patch WDDHF0CB8EA891631 KR insurance in DB (no API).
 *   pnpm exec tsx --import ./load-env.mjs scripts/run-wdd-kr-insurance-repair.ts
 */
import { db, systemLogsTable, vinCatalogTable, vinLookupsTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import {
  WDDHF0CB8EA891631_KR_INSURANCE_REPAIR_V1_MARKER,
  WDDHF0CB8EA891631_VIN,
} from "../src/lib/wddhf0cb8ea891631KrInsuranceRepair.js";
import { runWddhf0cb8ea891631KrInsuranceRepairBatch } from "../src/lib/wddhf0cb8ea891631KrInsuranceRepairJob.js";

async function main() {
  const counts = await db.execute(sql`
    SELECT
      (SELECT count(*)::int FROM vin_catalog WHERE vin = ${WDDHF0CB8EA891631_VIN}) AS catalog_exact,
      (SELECT count(*)::int FROM vin_lookups WHERE vin = ${WDDHF0CB8EA891631_VIN}) AS lookups_exact,
      (SELECT count(*)::int FROM vin_catalog WHERE vin ILIKE ${"%" + WDDHF0CB8EA891631_VIN.slice(-8)}) AS catalog_suffix,
      (SELECT count(*)::int FROM vin_catalog) AS catalog_total
  `);
  console.log("preflight", counts.rows?.[0] ?? counts.rows);

  const summary = await runWddhf0cb8ea891631KrInsuranceRepairBatch({ write: true });

  const [existing] = await db
    .select({ id: systemLogsTable.id })
    .from(systemLogsTable)
    .where(eq(systemLogsTable.message, WDDHF0CB8EA891631_KR_INSURANCE_REPAIR_V1_MARKER))
    .limit(1);

  if (!existing) {
    await db.insert(systemLogsTable).values({
      level: "info",
      message: WDDHF0CB8EA891631_KR_INSURANCE_REPAIR_V1_MARKER,
      context: JSON.stringify({
        vin: WDDHF0CB8EA891631_VIN,
        ...summary,
        at: new Date().toISOString(),
        via: "manual_script",
      }),
    });
  }

  // Verify claim amounts after write
  const [cat] = await db
    .select({ data: vinCatalogTable.data })
    .from(vinCatalogTable)
    .where(eq(vinCatalogTable.vin, WDDHF0CB8EA891631_VIN))
    .limit(1);
  const [look] = await db
    .select({ data: vinLookupsTable.data })
    .from(vinLookupsTable)
    .where(eq(vinLookupsTable.vin, WDDHF0CB8EA891631_VIN))
    .limit(1);

  const sample = (cat?.data ?? look?.data) as Record<string, unknown> | undefined;
  const claims = Array.isArray(sample?.insuranceClaims) ? sample!.insuranceClaims : [];
  console.log(JSON.stringify({
    vin: WDDHF0CB8EA891631_VIN,
    ...summary,
    sampleClaimCount: claims.length,
    sampleAmounts: claims.slice(0, 4).map((c: any) => ({
      date: c?.date,
      type: c?.type,
      lossAmount: c?.lossAmount,
    })),
  }, null, 2));
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
