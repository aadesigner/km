import type { OtherMediaItem } from "@/components/other-media-section";

type ReportLike = {
  otherMedia?: OtherMediaItem[] | null;
  photos?: string[] | null;
  photosHd?: string[] | null;
  serviceHistory?: Array<{ title?: string | null } | null> | null;
  vehicleExtras?: Array<{ key?: string | null; label?: string | null } | null> | null;
};

function isDossierUrl(url: string): boolean {
  return /v-h-r\.b-cdn\.net\/vhr\/(?:media|documents)\//i.test(url) || /\/vhr\/documents\//i.test(url);
}

function hasInspectionSignal(data: ReportLike): boolean {
  if ((data.serviceHistory ?? []).some((s) => /inspect/i.test(String(s?.title ?? "")))) return true;
  return (data.vehicleExtras ?? []).some((x) =>
    /inspect/i.test(`${x?.key ?? ""} ${x?.label ?? ""}`),
  );
}

/** Prefer stored otherMedia; otherwise recover dossier CDN URLs from photos for older reports. */
export function resolveReportOtherMedia(data: ReportLike | null | undefined): OtherMediaItem[] {
  if (!data) return [];
  const existing = Array.isArray(data.otherMedia) ? data.otherMedia : [];
  const cleanedExisting: OtherMediaItem[] = [];
  const seen = new Set<string>();
  for (const item of existing) {
    const url = typeof item?.url === "string" ? item.url.trim() : "";
    if (!url || seen.has(url)) continue;
    seen.add(url);
    cleanedExisting.push(item);
  }
  if (cleanedExisting.length > 0) return cleanedExisting;
  if (!hasInspectionSignal(data)) return [];

  const urls: string[] = [];
  for (const list of [data.photos, data.photosHd]) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      if (typeof raw !== "string" || !raw || !isDossierUrl(raw) || seen.has(raw)) continue;
      seen.add(raw);
      urls.push(raw);
    }
  }
  return urls.slice(0, 48).map((url) => ({
    url,
    hdUrl: null,
    kind: /\.pdf(\?|#|$)/i.test(url) || /\/documents\//i.test(url) ? "document" : "image",
    label: null,
    source: "inspection",
  }));
}
