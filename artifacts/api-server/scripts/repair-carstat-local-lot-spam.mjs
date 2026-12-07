/**
 * One-shot bulk repair for Carstat *local* lot-merge spam
 * (wrong photos, mixed NA mileage, 100–500 fake auction accidents).
 *
 * Dry-run by default. Does NOT run on API boot. Does NOT touch
 * Carstat VHR / Carstat USA / GetCar rows.
 *
 * Usage:
 *   pnpm exec tsx --import ./load-env.mjs scripts/repair-carstat-local-lot-spam.mjs
 *   pnpm exec tsx --import ./load-env.mjs scripts/repair-carstat-local-lot-spam.mjs --write
 *   pnpm exec tsx --import ./load-env.mjs scripts/repair-carstat-local-lot-spam.mjs --write --limit 200
 *   pnpm exec tsx --import ./load-env.mjs scripts/repair-carstat-local-lot-spam.mjs --vin WBA...
 */
import { runCarstatLocalLotSpamRepairBatch } from "../src/lib/carstatLocalLotSpamRepairJob.js";

const args = process.argv.slice(2);
const write = args.includes("--write");
const limitIdx = args.indexOf("--limit");
const limit = limitIdx >= 0 ? Math.max(1, Number(args[limitIdx + 1]) || 0) : undefined;
const vinIdx = args.indexOf("--vin");
const vin = vinIdx >= 0 ? String(args[vinIdx + 1] ?? "").trim().toUpperCase() : undefined;

const result = await runCarstatLocalLotSpamRepairBatch({
  write,
  limit: limit && limit > 0 ? limit : undefined,
  vin: vin || undefined,
});

console.log(JSON.stringify({ mode: write ? "write" : "dry-run", ...result }, null, 2));

if (!write && result.changed > 0) {
  console.log("\nDry-run only — nothing written. Re-run with --write to persist.");
  console.log("Protected VHR/USA/GetCar rows are skipped even if they appear in the scan.");
}

process.exit(0);
