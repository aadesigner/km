/**
 * Meta Conversions API (Purchase) — fire-and-forget after PayPal capture.
 * Never throws to the payment path; logs failures only.
 */

import crypto from "crypto";
import type { Payment } from "@workspace/db";
import { db, paymentsTable, systemSettingsTable } from "@workspace/db";
import { desc, eq } from "drizzle-orm";
import { logger } from "./logger.js";

export { parseCheckoutAttribution } from "./metaAttribution.js";
export type { CheckoutAttributionInput, ParsedCheckoutAttribution } from "./metaAttribution.js";

const META_GRAPH_VERSION = "v21.0";

function sha256Email(email: string | null | undefined): string | null {
  if (!email) return null;
  const normalized = email.trim().toLowerCase();
  if (!normalized || !normalized.includes("@")) return null;
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

async function resolveMetaPixelId(): Promise<string | null> {
  try {
    const [row] = await db
      .select({
        enabled: systemSettingsTable.analyticsMetaPixelEnabled,
        pixelId: systemSettingsTable.analyticsMetaPixelId,
      })
      .from(systemSettingsTable)
      .orderBy(desc(systemSettingsTable.id))
      .limit(1);
    if (!row?.enabled) return null;
    const id = row.pixelId?.trim();
    return id && /^\d{5,20}$/.test(id) ? id : null;
  } catch (err) {
    logger.warn({ err }, "meta_capi_pixel_lookup_failed");
    return null;
  }
}

/**
 * Send Purchase to Meta CAPI once per payment (matched to browser event_id purchase_{paypalOrderId}).
 * Safe to call on every completed path — skips when already sent or missing token/pixel.
 */
export async function sendMetaPurchaseCapi(opts: {
  payment: Payment;
  email?: string | null;
}): Promise<void> {
  try {
    const { payment, email } = opts;
    if (payment.metaCapiPurchaseSentAt) return;
    if ((payment.kind ?? "vin_report") !== "vin_report") return;
    if (payment.status !== "completed") return;

    const orderId = payment.paypalOrderId?.trim();
    if (!orderId) return;

    const token = process.env.META_CAPI_ACCESS_TOKEN?.trim();
    if (!token) return;

    const pixelId = await resolveMetaPixelId();
    if (!pixelId) return;

    const vin = payment.vin?.trim().toUpperCase();
    if (!vin) return;

    const value = Number(payment.amount);
    const currency = (payment.currency || "EUR").trim().toUpperCase();
    if (!Number.isFinite(value) || !currency) return;

    const userData: Record<string, unknown> = {};
    const em = sha256Email(email);
    if (em) userData.em = [em];
    if (payment.clientIp) userData.client_ip_address = payment.clientIp;
    if (payment.clientUserAgent) userData.client_user_agent = payment.clientUserAgent;
    if (payment.metaFbp) userData.fbp = payment.metaFbp;
    if (payment.metaFbc) userData.fbc = payment.metaFbc;

    const event: Record<string, unknown> = {
      event_name: "Purchase",
      event_time: Math.floor(Date.now() / 1000),
      event_id: `purchase_${orderId}`,
      action_source: "website",
      user_data: userData,
      custom_data: {
        value,
        currency,
        content_ids: [vin],
        content_type: "product",
      },
    };
    if (payment.eventSourceUrl) {
      event.event_source_url = payment.eventSourceUrl;
    }

    const body: Record<string, unknown> = { data: [event] };
    const testCode = process.env.META_TEST_EVENT_CODE?.trim();
    if (testCode) body.test_event_code = testCode;

    const url = `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(pixelId)}/events?access_token=${encodeURIComponent(token)}`;
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });

    if (!resp.ok) {
      const text = await resp.text().catch(() => "");
      logger.warn({
        msg: "meta_capi_purchase_failed",
        paymentId: payment.id,
        orderId,
        status: resp.status,
        body: text.slice(0, 300),
      });
      return;
    }

    await db
      .update(paymentsTable)
      .set({ metaCapiPurchaseSentAt: new Date(), updatedAt: new Date() })
      .where(eq(paymentsTable.id, payment.id));

    logger.info({
      msg: "meta_capi_purchase_sent",
      paymentId: payment.id,
      orderId,
      vin,
      value,
      currency,
    });
  } catch (err) {
    logger.warn({ err, paymentId: opts.payment.id }, "meta_capi_purchase_error");
  }
}

/** Non-blocking wrapper for payment handlers. */
export function voidMetaPurchaseCapi(opts: {
  payment: Payment;
  email?: string | null;
}): void {
  void sendMetaPurchaseCapi(opts);
}
