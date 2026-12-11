/**
 * Strip vendor / upstream API identity from VIN report payloads before they
 * leave the server. Internal stamps (dataSource, Carfax/AutoCheck type, …)
 * stay in the DB — clients only see opaque layout hints.
 */
import { redactCarstatUsaDataForClient } from "./carstatUsaReportSanitize.js";
import { redactCarstatVhrDataForClient } from "./carstatVhrReportSanitize.js";

/** Opaque UI mode — never vendor product names. */
export type ClientReportLayout = "events" | "usa_document" | "html_bundle";

const VENDOR_NAME_RE =
  /\b(carstat(_\w+)?|getcarapi|get\s*car\s*api|carfax|autocheck|experian)\b/gi;

export function toClientReportLayout(dataSource: unknown): ClientReportLayout | null {
  const ds = String(dataSource ?? "").trim().toLowerCase();
  if (ds === "getcarapi") return "events";
  if (ds === "carstat_usa") return "usa_document";
  if (ds === "carstat_vhr") return "html_bundle";
  return null;
}

function scrubVendorLabel(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed) return value;
  if (/^(carstat(_\w+)?|getcarapi|get\s*car\s*api|carfax|autocheck|experian)$/i.test(trimmed)) {
    return "Vehicle history";
  }
  if (!VENDOR_NAME_RE.test(trimmed)) return value;
  VENDOR_NAME_RE.lastIndex = 0;
  const cleaned = trimmed.replace(VENDOR_NAME_RE, "").replace(/\s{2,}/g, " ").trim();
  return cleaned || "Vehicle history";
}

function scrubHistorySources(rows: unknown): unknown {
  if (!Array.isArray(rows)) return rows;
  return rows.map((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) return row;
    const next = { ...(row as Record<string, unknown>) };
    if ("source" in next) next.source = scrubVendorLabel(next.source);
    if ("lotStatus" in next) next.lotStatus = scrubVendorLabel(next.lotStatus);
    if ("title" in next) next.title = scrubVendorLabel(next.title);
    if ("location" in next) next.location = scrubVendorLabel(next.location);
    if ("description" in next) next.description = scrubVendorLabel(next.description);
    return next;
  });
}

/**
 * Final client-facing transform: redact URLs, map dataSource → reportLayout,
 * drop vendor type strings (carfax/autocheck), scrub source labels.
 */
export function sanitizeVinReportDataForClient(data: unknown): Record<string, unknown> | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;

  // URL redaction still keys off internal dataSource — run before stripping it.
  let out = redactCarstatUsaDataForClient({ ...(data as Record<string, unknown>) });
  out = redactCarstatVhrDataForClient(out);

  const layout = toClientReportLayout(out.dataSource);
  delete out.dataSource;
  delete out.providerName;

  if (layout) {
    out.reportLayout = layout;
  }

  if (Array.isArray(out.mileageHistory)) {
    out.mileageHistory = scrubHistorySources(out.mileageHistory);
  }
  if (Array.isArray(out.auctionHistory)) {
    out.auctionHistory = scrubHistorySources(out.auctionHistory);
  }
  if (Array.isArray(out.ownerHistory)) {
    out.ownerHistory = scrubHistorySources(out.ownerHistory);
  }
  if (Array.isArray(out.serviceHistory)) {
    out.serviceHistory = scrubHistorySources(out.serviceHistory);
  }
  if (Array.isArray(out.accidents)) {
    out.accidents = scrubHistorySources(out.accidents);
  }

  return out;
}
