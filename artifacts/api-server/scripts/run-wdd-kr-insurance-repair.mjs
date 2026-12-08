/**
 * One-off runner: patch WDDHF0CB8EA891631 KR insurance in DB (no Carstat API).
 * Usage: node --import ./load-env.mjs scripts/run-wdd-kr-insurance-repair.mjs
 */
import { pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const distJob = join(here, "..", "dist", "lib", "wddhf0cb8ea891631KrInsuranceRepairJob.js");
const srcJob = join(here, "..", "src", "lib", "wddhf0cb8ea891631KrInsuranceRepairJob.ts");

async function main() {
  let mod;
  try {
    mod = await import(pathToFileURL(distJob).href);
  } catch {
    // Dev: tsx path
    const { register } = await import("node:module");
    // Prefer compiled if present; else dynamic import via tsx if available
    const { spawnSync } = await import("node:child_process");
    const r = spawnSync(
      process.execPath,
      [
        "--import",
        join(here, "..", "load-env.mjs"),
        "--import",
        "tsx",
        "-e",
        `
          import { runWddhf0cb8ea891631KrInsuranceRepairBatch } from ${JSON.stringify(pathToFileURL(srcJob).href)};
          import { db } from "@workspace/db";
          import { systemLogsTable } from "@workspace/db";
          import { eq } from "drizzle-orm";
          import { WDDHF0CB8EA891631_KR_INSURANCE_REPAIR_V1_MARKER, WDDHF0CB8EA891631_VIN } from ${JSON.stringify(pathToFileURL(join(here, "..", "src", "lib", "wddhf0cb8ea891631KrInsuranceRepair.ts")).href)};
          const summary = await runWddhf0cb8ea891631KrInsuranceRepairBatch({ write: true });
          const [existing] = await db.select({ id: systemLogsTable.id }).from(systemLogsTable).where(eq(systemLogsTable.message, WDDHF0CB8EA891631_KR_INSURANCE_REPAIR_V1_MARKER)).limit(1);
          if (!existing) {
            await db.insert(systemLogsTable).values({
              level: "info",
              message: WDDHF0CB8EA891631_KR_INSURANCE_REPAIR_V1_MARKER,
              context: JSON.stringify({ vin: WDDHF0CB8EA891631_VIN, ...summary, at: new Date().toISOString(), via: "manual_script" }),
            });
          }
          console.log(JSON.stringify({ vin: WDDHF0CB8EA891631_VIN, ...summary }, null, 2));
          process.exit(0);
        `,
      ],
      { stdio: "inherit", cwd: join(here, ".."), env: process.env },
    );
    process.exit(r.status ?? 1);
  }

  const summary = await mod.runWddhf0cb8ea891631KrInsuranceRepairBatch({ write: true });
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
