/**
 * Meta Conversions API helpers.
 * Never throws into payment paths — log and skip.
 */

import crypto from "crypto";
import type { Payment } from "@workspace/db";
import { db, paymentsTable, usersTable, systemSettingsTable } from "@workspace/db";
import { and, desc, eq, isNull } from "drizzle-orm";
import { logger } from "./logger.js";

export { parseCheckoutAttribution } from "./metaAttribution.js";
export type { CheckoutAttributionInput, ParsedCheckoutAttribution } from "./metaAttribution.js";

const META_GRAPH_VERSION = "v21.0";

export type MetaPaymentMethod = "paypal" | "pok";

function sha256Normalized(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function sha256Email(email: string | null | undefined): string | null {
  if (!email) return null;
  const normalized = email.trim().toLowerCase();
  if (!normalized || !normalized.includes("@")) return null;
  return sha256Normalized(normalized);
}

function sha256Phone(prefix: string | null | undefined, national: string | null | undefined): string | null {
  const digits = `${prefix ?? ""}${national ?? ""}`.replace(/\D+/g, "");
  if (digits.length < 7) return null;
  return sha256Normalized(digits);
}

/** Prefer env META_PIXEL_ID; fall back to admin Tracking setting. */
export function resolveMetaPixelIdSync(adminId?: string | null): string | null {
  const fromEnv = process.env.META_PIXEL_ID?.trim();
  if (fromEnv && /^\d{5,20}$/.test(fromEnv)) return fromEnv;
  const fromAdmin = adminId?.trim();
  if (fromAdmin && /^\d{5,20}$/.test(fromAdmin)) return fromAdmin;
  return null;
}

async function resolveMetaPixelId(): Promise<string | null> {
  const fromEnv = resolveMetaPixelIdSync(null);
  if (fromEnv) return fromEnv;
  try {
    const [row] = await db
      .select({ pixelId: systemSettingsTable.analyticsMetaPixelId })
      .from(systemSettingsTable)
      .orderBy(desc(systemSettingsTable.id))
      .limit(1);
    return resolveMetaPixelIdSync(row?.pixelId);
  } catch (err) {
    logger.warn({ err }, "meta_capi_pixel_lookup_failed");
    return null;
  }
}

function paymentMethodOf(payment: Payment): MetaPaymentMethod | null {
  if (payment.paypalOrderId?.trim()) return "paypal";
  if (payment.pokOrderId?.trim()) return "pok";
  return null;
}

function gatewayOrderId(payment: Payment): string | null {
  return payment.paypalOrderId?.trim() || payment.pokOrderId?.trim() || null;
}

export type SendMetaEventResult = {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  status?: number;
  body?: unknown;
  fbtrace_id?: string | null;
  events_received?: number | null;
};

/**
 * Low-level CAPI POST. Skips silently when token/pixel missing.
 * Does not touch payment rows.
 */
export async function sendMetaEvent(
  eventName: string,
  payload: {
    eventId: string;
    eventTime?: number;
    eventSourceUrl?: string | null;
    userData?: Record<string, unknown>;
    customData?: Record<string, unknown>;
  },
): Promise<SendMetaEventResult> {
  try {
    const token = process.env.META_CAPI_ACCESS_TOKEN?.trim();
    if (!token) return { ok: false, skipped: true, reason: "missing_token" };

    const pixelId = await resolveMetaPixelId();
    if (!pixelId) return { ok: false, skipped: true, reason: "missing_pixel" };

    const event: Record<string, unknown> = {
      event_name: eventName,
      event_time: payload.eventTime ?? Math.floor(Date.now() / 1000),
      event_id: payload.eventId,
      action_source: "website",
      user_data: payload.userData ?? {},
      custom_data: payload.customData ?? {},
    };
    if (payload.eventSourceUrl) event.event_source_url = payload.eventSourceUrl;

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

    const text = await resp.text().catch(() => "");
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? JSON.parse(text) as Record<string, unknown> : {};
    } catch {
      parsed = { raw: text.slice(0, 500) };
    }

    const fbtrace =
      (typeof parsed.fbtrace_id === "string" ? parsed.fbtrace_id : null)
      ?? resp.headers.get("x-fb-trace-id");

    if (!resp.ok) {
      logger.warn({
        msg: "meta_capi_event_failed",
        eventName,
        eventId: payload.eventId,
        status: resp.status,
        error: parsed.error ?? text.slice(0, 300),
        fbtrace_id: fbtrace,
      });
      return {
        ok: false,
        status: resp.status,
        body: parsed,
        fbtrace_id: fbtrace,
      };
    }

    const eventsReceived =
      typeof parsed.events_received === "number" ? parsed.events_received : null;

    return {
      ok: true,
      status: resp.status,
      body: parsed,
      fbtrace_id: fbtrace,
      events_received: eventsReceived,
    };
  } catch (err) {
    logger.warn({ err, eventName, eventId: payload.eventId }, "meta_capi_event_error");
    return { ok: false, reason: "exception" };
  }
}

async function loadBuyerPii(userId: string): Promise<{
  email: string | null;
  phonePrefix: string | null;
  phoneNational: string | null;
}> {
  try {
    const [buyer] = await db
      .select({
        email: usersTable.email,
        phonePrefix: usersTable.phonePrefix,
        phoneNational: usersTable.phoneNational,
      })
      .from(usersTable)
      .where(eq(usersTable.id, userId))
      .limit(1);
    return {
      email: buyer?.email ?? null,
      phonePrefix: buyer?.phonePrefix ?? null,
      phoneNational: buyer?.phoneNational ?? null,
    };
  } catch {
    return { email: null, phonePrefix: null, phoneNational: null };
  }
}

/**
 * Purchase CAPI for a completed VIN-report payment (PayPal or POK).
 * Idempotent via meta_capi_purchase_sent_at (purchase_tracked).
 */
export async function trackPurchase(payment: Payment): Promise<void> {
  try {
    if (payment.metaCapiPurchaseSentAt) return;
    if ((payment.kind ?? "vin_report") !== "vin_report") return;
    if (payment.status !== "completed") return;

    const orderId = gatewayOrderId(payment);
    const method = paymentMethodOf(payment);
    if (!orderId || !method) return;

    const token = process.env.META_CAPI_ACCESS_TOKEN?.trim();
    if (!token) return;

    const vin = payment.vin?.trim().toUpperCase();
    if (!vin) return;

    const value = Number(payment.amount);
    const currency = (payment.currency || "EUR").trim().toUpperCase();
    if (!Number.isFinite(value) || !currency) return;

    // Claim the send slot first so concurrent capture/webhook cannot double-send.
    const [claimed] = await db
      .update(paymentsTable)
      .set({ metaCapiPurchaseSentAt: new Date(), updatedAt: new Date() })
      .where(and(
        eq(paymentsTable.id, payment.id),
        isNull(paymentsTable.metaCapiPurchaseSentAt),
      ))
      .returning({ id: paymentsTable.id });
    if (!claimed) return;

    const buyer = await loadBuyerPii(payment.userId);
    const userData: Record<string, unknown> = {};
    const em = sha256Email(buyer.email);
    if (em) userData.em = [em];
    const ph = sha256Phone(buyer.phonePrefix, buyer.phoneNational);
    if (ph) userData.ph = [ph];
    if (payment.clientIp) userData.client_ip_address = payment.clientIp;
    if (payment.clientUserAgent) userData.client_user_agent = payment.clientUserAgent;
    if (payment.metaFbp) userData.fbp = payment.metaFbp;
    if (payment.metaFbc) userData.fbc = payment.metaFbc;

    const result = await sendMetaEvent("Purchase", {
      eventId: `purchase_${orderId}`,
      eventSourceUrl: payment.eventSourceUrl,
      userData,
      customData: {
        value,
        currency,
        content_ids: [vin],
        content_type: "product",
        payment_method: method,
      },
    });

    if (result.skipped || !result.ok) {
      // Clear claim so a later confirm/webhook retry can send.
      await db
        .update(paymentsTable)
        .set({ metaCapiPurchaseSentAt: null, updatedAt: new Date() })
        .where(eq(paymentsTable.id, payment.id));
      if (!result.skipped) {
        logger.warn({
          msg: "meta_capi_purchase_not_ok",
          paymentId: payment.id,
          orderId,
          status: result.status,
          body: result.body,
          fbtrace_id: result.fbtrace_id,
        });
      }
      return;
    }

    logger.info({
      msg: "meta_capi_purchase_sent",
      paymentId: payment.id,
      orderId,
      method,
      vin,
      value,
      currency,
      events_received: result.events_received,
      fbtrace_id: result.fbtrace_id,
    });
  } catch (err) {
    logger.warn({ err, paymentId: payment.id }, "meta_capi_purchase_error");
  }
}

/** Non-blocking Purchase enqueue. */
export function voidTrackPurchase(payment: Payment): void {
  void trackPurchase(payment);
}

/** @deprecated use voidTrackPurchase */
export function voidMetaPurchaseCapi(opts: { payment: Payment; email?: string | null }): void {
  voidTrackPurchase(opts.payment);
}

/** Admin / test helper — send a PageView via CAPI and return Meta's raw response. */
export async function sendMetaTestPageView(opts?: {
  eventSourceUrl?: string | null;
  clientIp?: string | null;
  userAgent?: string | null;
}): Promise<SendMetaEventResult> {
  const userData: Record<string, unknown> = {};
  if (opts?.clientIp) userData.client_ip_address = opts.clientIp;
  if (opts?.userAgent) userData.client_user_agent = opts.userAgent;

  return sendMetaEvent("PageView", {
    eventId: `test_pv_${Date.now()}`,
    eventSourceUrl: opts?.eventSourceUrl ?? process.env.SITE_URL?.trim() ?? "https://kmcheck.com",
    userData,
    customData: {},
  });
}
