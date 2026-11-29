import { db, paymentsTable } from "@workspace/db";
import { eq, inArray, sql } from "drizzle-orm";
import {
  buildLoyaltySnapshot,
  nextLoyaltyPrice,
  type LoyaltySnapshot,
} from "./loyaltyPricing.js";

export * from "./loyaltyPricing.js";

/**
 * Option C progress:
 * - each completed paid vin_report (amount > 0) = 1
 * - each credit on completed credit_pack = credits (at purchase time)
 * Excludes free coupons, credit_redemption, admin balance tweaks.
 */
export async function getUserLoyaltyProgress(userId: string): Promise<number> {
  if (!userId) return 0;
  const [row] = await db
    .select({
      progress: sql<number>`COALESCE(SUM(
        CASE
          WHEN COALESCE(${paymentsTable.kind}, 'vin_report') = 'vin_report'
            AND ${paymentsTable.status} = 'completed'
            AND ${paymentsTable.amount} > 0
          THEN 1
          WHEN ${paymentsTable.kind} = 'credit_pack'
            AND ${paymentsTable.status} = 'completed'
          THEN COALESCE(${paymentsTable.credits}, 0)
          ELSE 0
        END
      ), 0)`.mapWith(Number),
    })
    .from(paymentsTable)
    .where(eq(paymentsTable.userId, userId));

  return Math.max(0, Math.floor(Number(row?.progress ?? 0) || 0));
}

/** Batch progress for admin user lists — one grouped query, no N+1. */
export async function getLoyaltyProgressByUserIds(
  userIds: string[],
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (userIds.length === 0) return map;

  const rows = await db
    .select({
      userId: paymentsTable.userId,
      progress: sql<number>`COALESCE(SUM(
        CASE
          WHEN COALESCE(${paymentsTable.kind}, 'vin_report') = 'vin_report'
            AND ${paymentsTable.status} = 'completed'
            AND ${paymentsTable.amount} > 0
          THEN 1
          WHEN ${paymentsTable.kind} = 'credit_pack'
            AND ${paymentsTable.status} = 'completed'
          THEN COALESCE(${paymentsTable.credits}, 0)
          ELSE 0
        END
      ), 0)`.mapWith(Number),
    })
    .from(paymentsTable)
    .where(inArray(paymentsTable.userId, userIds))
    .groupBy(paymentsTable.userId);

  for (const row of rows) {
    map.set(row.userId, Math.max(0, Math.floor(Number(row.progress ?? 0) || 0)));
  }
  return map;
}

/** Resolve single-report base for an authenticated user (loyalty-aware). */
export async function resolveLoyaltySingleReportPrice(
  userId: string,
  catalogSalePrice: number,
): Promise<{ progress: number; basePrice: number }> {
  const progress = await getUserLoyaltyProgress(userId);
  return {
    progress,
    basePrice: nextLoyaltyPrice(catalogSalePrice, progress),
  };
}

export async function getUserLoyaltySnapshot(
  userId: string,
  catalogSalePrice: number,
  currency = "EUR",
): Promise<LoyaltySnapshot> {
  const progress = await getUserLoyaltyProgress(userId);
  return buildLoyaltySnapshot(progress, catalogSalePrice, currency);
}
