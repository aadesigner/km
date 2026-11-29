import { roundCurrencyAmount } from "@workspace/db/schema";

/** Euro step down per loyalty unit purchased. */
export const LOYALTY_STEP = 1;
/** Floor price for single-report loyalty (€10.99 forever after Level 5). */
export const LOYALTY_FLOOR = 10.99;
/**
 * Max progress index for discrete levels.
 * progress 0 → Level 0 (no payments), progress ≥5 → Level 5 (Max / floor).
 */
export const LOYALTY_MAX_PROGRESS_FOR_LEVEL = 5;

export type LoyaltyTimelineStatus = "done" | "current" | "upcoming";

export interface LoyaltyTimelineStep {
  level: number;
  price: number;
  status: LoyaltyTimelineStatus;
}

export interface LoyaltySnapshot {
  progress: number;
  level: number;
  levelLabel: string;
  nextPrice: number;
  catalogSalePrice: number;
  currency: string;
  timeline: LoyaltyTimelineStep[];
  atFloor: boolean;
}

/** Level badge: progress 0 → Level 0 … progress ≥5 → Level 5 (Max). */
export function loyaltyLevel(progress: number): number {
  const p = Math.max(0, Math.floor(Number(progress) || 0));
  return Math.min(p, LOYALTY_MAX_PROGRESS_FOR_LEVEL);
}

export function loyaltyLevelLabel(level: number): string {
  const n = Math.max(0, Math.min(LOYALTY_MAX_PROGRESS_FOR_LEVEL, Math.floor(Number(level) || 0)));
  if (n <= 0) return "Level 0";
  return n >= LOYALTY_MAX_PROGRESS_FOR_LEVEL ? `Level ${n} · Max` : `Level ${n}`;
}

/**
 * Next single-report price for a user.
 * Uses roundCurrencyAmount only — never normalizeCatalogPrice (which snaps 14.99→15.99).
 */
export function nextLoyaltyPrice(catalogSale: number, progress: number): number {
  const sale = roundCurrencyAmount(Number(catalogSale) || 0);
  const p = Math.max(0, Math.floor(Number(progress) || 0));
  const raw = sale - p * LOYALTY_STEP;
  return roundCurrencyAmount(Math.max(LOYALTY_FLOOR, raw));
}

/** Full ladder timeline for UI (Level 0…5 from catalog sale down to floor). */
export function loyaltyTimeline(catalogSale: number, progress: number): LoyaltyTimelineStep[] {
  const sale = roundCurrencyAmount(Number(catalogSale) || 0);
  const p = Math.max(0, Math.floor(Number(progress) || 0));
  const currentIdx = Math.min(p, LOYALTY_MAX_PROGRESS_FOR_LEVEL);
  const steps: LoyaltyTimelineStep[] = [];
  for (let i = 0; i <= LOYALTY_MAX_PROGRESS_FOR_LEVEL; i++) {
    const level = i;
    const price = nextLoyaltyPrice(sale, i);
    let status: LoyaltyTimelineStatus;
    if (i < currentIdx) status = "done";
    else if (i === currentIdx) status = "current";
    else status = "upcoming";
    steps.push({ level, price, status });
  }
  return steps;
}

export function buildLoyaltySnapshot(
  progress: number,
  catalogSalePrice: number,
  currency = "EUR",
): LoyaltySnapshot {
  const p = Math.max(0, Math.floor(Number(progress) || 0));
  const sale = roundCurrencyAmount(Number(catalogSalePrice) || 0);
  const nextPrice = nextLoyaltyPrice(sale, p);
  const level = loyaltyLevel(p);
  return {
    progress: p,
    level,
    levelLabel: loyaltyLevelLabel(level),
    nextPrice,
    catalogSalePrice: sale,
    currency: currency || "EUR",
    timeline: loyaltyTimeline(sale, p),
    atFloor: nextPrice <= LOYALTY_FLOOR + 1e-9,
  };
}

/** Pure helper for tests: compute progress from payment-like rows. */
export function computeLoyaltyProgressFromPayments(
  rows: Array<{ kind?: string | null; status?: string | null; amount?: number | null; credits?: number | null }>,
): number {
  let progress = 0;
  for (const row of rows) {
    const kind = row.kind ?? "vin_report";
    const status = row.status ?? "";
    if (status !== "completed") continue;
    if (kind === "vin_report" && Number(row.amount ?? 0) > 0) {
      progress += 1;
      continue;
    }
    if (kind === "credit_pack") {
      progress += Math.max(0, Math.floor(Number(row.credits ?? 0) || 0));
    }
  }
  return progress;
}
