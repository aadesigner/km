import crypto from "crypto";
import { isAllowedImageHost } from "./imageHostAllowlist.js";

function deriveKey(): Buffer {
  const secret = process.env.JWT_SECRET ?? "dev-insecure-secret-change-in-production";
  return crypto.createHash("sha256").update(secret).digest();
}

/** Stable IV per URL so proxy URLs stay cacheable across API responses. */
function ivForUrl(url: string): Buffer {
  return crypto.createHash("sha256").update(`vin-img:${url}`).digest().subarray(0, 12);
}

/** Tokens valid through end of tomorrow UTC — stable within a calendar day per upstream URL. */
function tokenExpirySec(): number {
  const now = Math.floor(Date.now() / 1000);
  const dayStart = Math.floor(now / 86400) * 86400;
  return dayStart + 86400 * 2;
}

export function signImageToken(url: string): string {
  const key = deriveKey();
  const iv = ivForUrl(url);
  const plaintext = JSON.stringify({
    url,
    exp: tokenExpirySec(),
  });
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    iv.toString("base64url"),
    encrypted.toString("base64url"),
    tag.toString("base64url"),
  ].join(".");
}

export function verifyImageToken(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const key = deriveKey();
    const iv = Buffer.from(parts[0], "base64url");
    const encrypted = Buffer.from(parts[1], "base64url");
    const tag = Buffer.from(parts[2], "base64url");
    if (iv.length !== 12 || tag.length !== 16) return null;
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const plaintext = decipher.update(encrypted).toString("utf8") + decipher.final("utf8");
    const { url, exp } = JSON.parse(plaintext) as { url?: string; exp?: number };
    if (!url || typeof url !== "string") return null;
    if (typeof exp === "number" && exp < Math.floor(Date.now() / 1000)) return null;
    return url;
  } catch {
    return null;
  }
}

export function buildImageProxyUrl(
  upstreamUrl: string,
  opts?: { baseApiUrl?: string; mediaVersion?: number },
): string {
  const base = (opts?.baseApiUrl ?? "").replace(/\/$/, "");
  const token = encodeURIComponent(signImageToken(upstreamUrl));
  let url = `${base}/api/vin/image?token=${token}`;
  if (opts?.mediaVersion != null && Number.isFinite(opts.mediaVersion)) {
    url += `&v=${opts.mediaVersion}`;
  }
  return url;
}

/** Proxy Carstat hosts only; pass through other URLs so reports can use any public HTTPS image. */
export function resolveVinPhotoUrlForClient(
  upstreamUrl: string,
  opts?: { baseApiUrl?: string; mediaVersion?: number },
): string {
  if (upstreamUrl.startsWith("/api/vin/image")) return upstreamUrl;
  try {
    const parsed = new URL(upstreamUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return upstreamUrl;
    if (isAllowedImageHost(parsed.hostname)) {
      return buildImageProxyUrl(upstreamUrl, opts);
    }
  } catch {
    return upstreamUrl;
  }
  return upstreamUrl;
}

export function proxyPhotos(
  photos: unknown,
  baseApiUrl: string,
  mediaVersion?: number,
): string[] {
  if (!Array.isArray(photos)) return [];
  return (photos as unknown[]).flatMap((p) => {
    if (typeof p !== "string" || !p) return [];
    return [resolveVinPhotoUrlForClient(p, { baseApiUrl, mediaVersion })];
  });
}

/**
 * Older Carstat normalizes dumped inspection media into `photos` only.
 * When a report clearly has inspection history, recover dossier CDN URLs into `otherMedia`
 * so the “Other images & documents” block can render without a provider refresh.
 */
export function ensureOtherMedia(data: Record<string, unknown>): Record<string, unknown> {
  const existing = data.otherMedia;
  if (Array.isArray(existing) && existing.length > 0) return data;

  const serviceHistory = Array.isArray(data.serviceHistory) ? data.serviceHistory : [];
  const extras = Array.isArray(data.vehicleExtras) ? data.vehicleExtras : [];
  const hasInspection =
    serviceHistory.some((s) => {
      if (!s || typeof s !== "object" || Array.isArray(s)) return false;
      return /inspect/i.test(String((s as { title?: unknown }).title ?? ""));
    })
    || extras.some((x) => {
      if (!x || typeof x !== "object" || Array.isArray(x)) return false;
      const row = x as { key?: unknown; label?: unknown };
      return /inspect/i.test(`${row.key ?? ""} ${row.label ?? ""}`);
    });
  if (!hasInspection) return data;

  const urls = new Set<string>();
  for (const list of [data.photos, data.photosHd]) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      if (typeof raw !== "string" || !raw) continue;
      if (!/v-h-r\.b-cdn\.net\/vhr\/(?:media|documents)\//i.test(raw) && !/\/vhr\/documents\//i.test(raw)) {
        continue;
      }
      urls.add(raw);
    }
  }
  if (urls.size === 0) return data;

  return {
    ...data,
    otherMedia: [...urls].slice(0, 48).map((url) => ({
      url,
      hdUrl: null,
      kind: /\.pdf(\?|#|$)/i.test(url) || /\/documents\//i.test(url) ? "document" : "image",
      label: null,
      source: "inspection",
    })),
  };
}

export function transformVinPhotoData(
  data: unknown,
  mediaVersion?: number,
): unknown {
  if (!data || typeof data !== "object" || Array.isArray(data)) return data;
  const record = ensureOtherMedia(data as Record<string, unknown>);
  const result: Record<string, unknown> = { ...record };
  if (Array.isArray(record.photos)) {
    result.photos = (record.photos as unknown[])
      .filter((p): p is string => typeof p === "string" && p.length > 0)
      .map((p) => resolveVinPhotoUrlForClient(p, { mediaVersion }));
  }
  if (Array.isArray(record.photosHd)) {
    result.photosHd = (record.photosHd as unknown[])
      .filter((p): p is string => typeof p === "string" && p.length > 0)
      .map((p) => resolveVinPhotoUrlForClient(p, { mediaVersion }));
  }
  if (Array.isArray(record.photos360Exterior)) {
    result.photos360Exterior = (record.photos360Exterior as unknown[])
      .filter((p): p is string => typeof p === "string" && p.length > 0)
      .map((p) => resolveVinPhotoUrlForClient(p, { mediaVersion }));
  }
  if (Array.isArray(record.photos360Interior)) {
    result.photos360Interior = (record.photos360Interior as unknown[])
      .filter((p): p is string => typeof p === "string" && p.length > 0)
      .map((p) => resolveVinPhotoUrlForClient(p, { mediaVersion }));
  }
  if (typeof record.thumbnailUrl === "string" && record.thumbnailUrl) {
    result.thumbnailUrl = resolveVinPhotoUrlForClient(record.thumbnailUrl, { mediaVersion });
  }
  if (Array.isArray(record.photoAlternates)) {
    result.photoAlternates = (record.photoAlternates as unknown[]).map((p) => {
      if (typeof p !== "string" || !p) return null;
      return resolveVinPhotoUrlForClient(p, { mediaVersion });
    });
  }
  if (Array.isArray(record.otherMedia)) {
    result.otherMedia = (record.otherMedia as unknown[])
      .filter((item): item is Record<string, unknown> => !!item && typeof item === "object" && !Array.isArray(item))
      .map((item) => {
        const url = typeof item.url === "string" ? item.url : "";
        if (!url) return null;
        const hdUrl = typeof item.hdUrl === "string" && item.hdUrl ? item.hdUrl : null;
        return {
          ...item,
          url: resolveVinPhotoUrlForClient(url, { mediaVersion }),
          ...(hdUrl
            ? { hdUrl: resolveVinPhotoUrlForClient(hdUrl, { mediaVersion }) }
            : {}),
        };
      })
      .filter(Boolean);
  }
  return result;
}
