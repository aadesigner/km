/**
 * Aggregate estimated API fees for collected payments by joining linked VIN lookups.
 * Used by admin stats + transactions (past payments included carefully).
 *
 * Pending VIN fulfillments (`pending_manual` / open pending queue) → API fee €0
 * (processor/PayPal/POK fees only).
 */

import {
  db,
  paymentsTable,
  vinLookupsTable,
  pendingVinChecksTable,
  pendingVinCheckRequestsTable,
} from "@workspace/db";
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import {
  estimateApiFeeEurFromLookup,
  roundMoneyCents,
} from "./api-provider-fees.js";
import { SQL_COLLECTED_REVENUE_ROW_FILTER } from "./recordedPayments.js";

function dayKeyUtc(d: Date | null | undefined): string | null {
  if (!d) return null;
  return d.toISOString().slice(0, 10);
}

type LookupFeeRow = {
  providerName: string | null;
  fromCache: boolean;
  status: string;
  data: unknown;
};

/** Payments still waiting on admin pending-VIN publish → no API fee. */
async function loadOpenPendingFulfillmentPaymentIds(
  paymentIds: number[],
): Promise<Set<number>> {
  const out = new Set<number>();
  if (!paymentIds.length) return out;

  const rows = await db.select({
    paymentId: pendingVinCheckRequestsTable.paymentId,
  })
    .from(pendingVinCheckRequestsTable)
    .innerJoin(
      pendingVinChecksTable,
      eq(pendingVinCheckRequestsTable.pendingVinCheckId, pendingVinChecksTable.id),
    )
    .where(and(
      inArray(pendingVinCheckRequestsTable.paymentId, paymentIds),
      eq(pendingVinChecksTable.status, "open"),
      isNotNull(pendingVinCheckRequestsTable.paymentId),
    ));

  for (const row of rows) {
    if (row.paymentId != null) out.add(row.paymentId);
  }
  return out;
}

/**
 * Resolve the lookup that delivered a payment — prefer explicit links, else newest complete for VIN+user.
 * Never borrow another complete lookup for open pending-VIN fulfillments.
 */
async function loadLookupsForPayments(
  rows: Array<{
    id: number;
    userId: string;
    vin: string | null;
    vinLookupId: number | null;
  }>,
  openPendingPaymentIds: Set<number>,
): Promise<Map<number, LookupFeeRow>> {
  const byPayment = new Map<number, LookupFeeRow>();
  if (!rows.length) return byPayment;

  const lookupIds = [...new Set(
    rows.map((r) => r.vinLookupId).filter((id): id is number => Number.isFinite(id) && id > 0),
  )];
  const paymentIds = rows.map((r) => r.id);

  const [byIdRows, byPaymentIdRows] = await Promise.all([
    lookupIds.length
      ? db.select({
          id: vinLookupsTable.id,
          providerName: vinLookupsTable.providerName,
          fromCache: vinLookupsTable.fromCache,
          status: vinLookupsTable.status,
          data: vinLookupsTable.data,
        })
        .from(vinLookupsTable)
        .where(inArray(vinLookupsTable.id, lookupIds))
      : Promise.resolve([]),
    paymentIds.length
      ? db.select({
          id: vinLookupsTable.id,
          paymentId: vinLookupsTable.paymentId,
          providerName: vinLookupsTable.providerName,
          fromCache: vinLookupsTable.fromCache,
          status: vinLookupsTable.status,
          data: vinLookupsTable.data,
        })
        .from(vinLookupsTable)
        .where(inArray(vinLookupsTable.paymentId, paymentIds))
      : Promise.resolve([]),
  ]);

  const lookupById = new Map(byIdRows.map((r) => [r.id, r]));
  const lookupByPaymentId = new Map<number, (typeof byPaymentIdRows)[number]>();
  for (const row of byPaymentIdRows) {
    if (row.paymentId == null) continue;
    const prev = lookupByPaymentId.get(row.paymentId);
    // Prefer pending_manual over a sibling complete when both exist for the same payment.
    if (!prev) {
      lookupByPaymentId.set(row.paymentId, row);
      continue;
    }
    if (row.status === "pending_manual" && prev.status !== "pending_manual") {
      lookupByPaymentId.set(row.paymentId, row);
      continue;
    }
    if (prev.status === "pending_manual" && row.status !== "pending_manual") {
      continue;
    }
    if (row.id > prev.id) lookupByPaymentId.set(row.paymentId, row);
  }

  const needFallback: typeof rows = [];
  for (const pay of rows) {
    const linked =
      (pay.vinLookupId ? lookupById.get(pay.vinLookupId) : null)
      ?? lookupByPaymentId.get(pay.id)
      ?? null;
    if (linked) {
      byPayment.set(pay.id, {
        providerName: linked.providerName,
        fromCache: linked.fromCache,
        status: linked.status,
        data: linked.data,
      });
    } else if (
      pay.vin
      && pay.userId
      && !openPendingPaymentIds.has(pay.id)
    ) {
      // Open pending fulfillments: payment fees only — do not inherit another report's API cost.
      needFallback.push(pay);
    }
  }

  if (needFallback.length) {
    // Batch last-resort: newest complete lookup per user+VIN (covers older unlinked rows).
    const vins = [...new Set(needFallback.map((p) => p.vin!).filter(Boolean))];
    const userIds = [...new Set(needFallback.map((p) => p.userId).filter(Boolean))];
    if (vins.length && userIds.length) {
      const candidates = await db.select({
        id: vinLookupsTable.id,
        userId: vinLookupsTable.userId,
        vin: vinLookupsTable.vin,
        providerName: vinLookupsTable.providerName,
        fromCache: vinLookupsTable.fromCache,
        status: vinLookupsTable.status,
        data: vinLookupsTable.data,
      })
        .from(vinLookupsTable)
        .where(and(
          inArray(vinLookupsTable.userId, userIds),
          inArray(vinLookupsTable.vin, vins),
          eq(vinLookupsTable.status, "complete"),
        ))
        .orderBy(desc(vinLookupsTable.id));

      const bestByUserVin = new Map<string, LookupFeeRow>();
      for (const row of candidates) {
        if (!row.userId || !row.vin) continue;
        const key = `${row.userId}|${row.vin}`;
        if (!bestByUserVin.has(key)) {
          bestByUserVin.set(key, {
            providerName: row.providerName,
            fromCache: row.fromCache,
            status: row.status,
            data: row.data,
          });
        }
      }

      for (const pay of needFallback) {
        if (!pay.vin) continue;
        const hit = bestByUserVin.get(`${pay.userId}|${pay.vin}`);
        if (hit) byPayment.set(pay.id, hit);
      }
    }
  }

  return byPayment;
}

function feeFromLookup(
  lookup: LookupFeeRow | undefined,
  opts?: { openPending?: boolean },
): number {
  // Pending VIN fulfillments: PayPal/POK only — no Carstat/VHR API cost until delivered complete.
  if (opts?.openPending) return 0;
  if (!lookup) return 0;
  if (lookup.status === "pending_manual") return 0;
  return estimateApiFeeEurFromLookup({
    providerName: lookup.providerName,
    fromCache: lookup.fromCache,
    status: lookup.status,
    data: lookup.data,
  });
}

export async function estimateApiFeesForPaymentIds(
  paymentIds: number[],
): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  if (!paymentIds.length) return out;

  const pays = await db.select({
    id: paymentsTable.id,
    userId: paymentsTable.userId,
    vin: paymentsTable.vin,
    vinLookupId: paymentsTable.vinLookupId,
    kind: paymentsTable.kind,
  })
    .from(paymentsTable)
    .where(inArray(paymentsTable.id, paymentIds));

  const eligible = pays.filter((p) => {
    const kind = p.kind ?? "vin_report";
    return kind !== "credit_pack" && kind !== "credit_redemption";
  });

  const openPendingIds = await loadOpenPendingFulfillmentPaymentIds(eligible.map((p) => p.id));
  const lookups = await loadLookupsForPayments(eligible, openPendingIds);
  for (const pay of eligible) {
    out.set(pay.id, feeFromLookup(lookups.get(pay.id), {
      openPending: openPendingIds.has(pay.id),
    }));
  }
  for (const id of paymentIds) {
    if (!out.has(id)) out.set(id, 0);
  }
  return out;
}

export type ApiFeeTotals = {
  totalApiFees: number;
  /** UTC day → API fee sum (from UTC year-start or ~90d, whichever is earlier). */
  apiFeesByDay: Array<{ date: string; apiFees: number }>;
};

const API_FEE_TOTALS_TTL_MS = 60_000;
let apiFeeTotalsCache: { at: number; value: ApiFeeTotals } | null = null;

export function invalidatePaymentApiFeeTotalsCache(): void {
  apiFeeTotalsCache = null;
}

/**
 * All-time + daily API fee totals for collected-revenue payments.
 * Cache hits count as €0; costs follow the linked delivered lookup sources.
 */
export async function computeCollectedPaymentApiFeeTotals(): Promise<ApiFeeTotals> {
  const now = Date.now();
  if (apiFeeTotalsCache && now - apiFeeTotalsCache.at < API_FEE_TOTALS_TTL_MS) {
    return apiFeeTotalsCache.value;
  }

  const value = await computeCollectedPaymentApiFeeTotalsUncached();
  apiFeeTotalsCache = { at: now, value };
  return value;
}

async function computeCollectedPaymentApiFeeTotalsUncached(): Promise<ApiFeeTotals> {
  const pays = await db.execute(sql`
    SELECT
      p.id,
      p.user_id AS "userId",
      p.vin,
      p.vin_lookup_id AS "vinLookupId",
      p.kind,
      p.created_at AS "createdAt"
    FROM payments p
    WHERE ${sql.raw(SQL_COLLECTED_REVENUE_ROW_FILTER)}
  `);

  const rows = (pays.rows ?? []) as Array<{
    id: number;
    userId: string;
    vin: string | null;
    vinLookupId: number | null;
    kind: string | null;
    createdAt: Date | string | null;
  }>;

  const eligible = rows.filter((p) => {
    const kind = p.kind ?? "vin_report";
    return kind !== "credit_pack" && kind !== "credit_redemption";
  });

  const eligibleIds = eligible.map((p) => Number(p.id));
  const openPendingIds = await loadOpenPendingFulfillmentPaymentIds(eligibleIds);
  const lookups = await loadLookupsForPayments(
    eligible.map((p) => ({
      id: Number(p.id),
      userId: String(p.userId),
      vin: p.vin,
      vinLookupId: p.vinLookupId != null ? Number(p.vinLookupId) : null,
    })),
    openPendingIds,
  );

  let totalApiFees = 0;
  const byDay = new Map<string, number>();
  // Keep daily series back to UTC year start (same window as admin revenue-by-day),
  // so period cards (incl. year) can sum API fees without inventing history.
  const now = new Date();
  const yearStartKey = `${now.getUTCFullYear()}-01-01`;
  const rolling = new Date(now);
  rolling.setUTCDate(rolling.getUTCDate() - 89);
  const rollingKey = rolling.toISOString().slice(0, 10);
  const cutoffKey = yearStartKey < rollingKey ? yearStartKey : rollingKey;

  for (const pay of eligible) {
    const payId = Number(pay.id);
    const fee = feeFromLookup(lookups.get(payId), {
      openPending: openPendingIds.has(payId),
    });
    totalApiFees += fee;
    const created = pay.createdAt instanceof Date
      ? pay.createdAt
      : pay.createdAt
        ? new Date(pay.createdAt)
        : null;
    const day = dayKeyUtc(created);
    if (day && day >= cutoffKey) {
      byDay.set(day, roundMoneyCents((byDay.get(day) ?? 0) + fee));
    }
  }

  return {
    totalApiFees: roundMoneyCents(totalApiFees),
    apiFeesByDay: [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, apiFees]) => ({ date, apiFees })),
  };
}
