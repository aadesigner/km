/**
 * Capture Meta + UTM attribution at checkout start (no DB / CAPI deps).
 */

import type { Request } from "express";

export type CheckoutAttributionInput = {
  fbp?: string | null;
  fbc?: string | null;
  eventSourceUrl?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
};

export type ParsedCheckoutAttribution = {
  metaFbp: string | null;
  metaFbc: string | null;
  clientIp: string | null;
  clientUserAgent: string | null;
  eventSourceUrl: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  utmTerm: string | null;
};

function trimAttr(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  if (!v) return null;
  return v.slice(0, max);
}

/** Parse optional client attribution from create-order body + Cookie header. */
export function parseCheckoutAttribution(
  body: CheckoutAttributionInput | null | undefined,
  req: Request,
): ParsedCheckoutAttribution {
  const cookieHeader = typeof req.headers.cookie === "string" ? req.headers.cookie : "";
  const cookieVal = (name: string): string | null => {
    const m = cookieHeader.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
    if (!m?.[1]) return null;
    try {
      return decodeURIComponent(m[1]).trim().slice(0, 255) || null;
    } catch {
      return m[1].trim().slice(0, 255) || null;
    }
  };

  const rawIp =
    (String(req.headers["x-forwarded-for"] ?? "")).split(",")[0]?.trim()
    || req.socket.remoteAddress
    || null;
  const uaHeader = req.headers["user-agent"];
  const ua = typeof uaHeader === "string" ? uaHeader.trim().slice(0, 512) : null;

  return {
    metaFbp: trimAttr(body?.fbp, 255) ?? cookieVal("_fbp"),
    metaFbc: trimAttr(body?.fbc, 255) ?? cookieVal("_fbc"),
    clientIp: rawIp ? rawIp.slice(0, 64) : null,
    clientUserAgent: ua,
    eventSourceUrl: trimAttr(body?.eventSourceUrl, 500),
    utmSource: trimAttr(body?.utmSource, 128),
    utmMedium: trimAttr(body?.utmMedium, 128),
    utmCampaign: trimAttr(body?.utmCampaign, 128),
    utmContent: trimAttr(body?.utmContent, 128),
    utmTerm: trimAttr(body?.utmTerm, 128),
  };
}
