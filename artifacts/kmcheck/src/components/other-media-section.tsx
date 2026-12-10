import { useMemo, useState } from "react";
import { FileText, Images } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ReportReveal } from "@/components/report-reveal";
import { VinReportSection, VinReportSectionHeader } from "@/components/vin-report-section";
import { PhotoLightbox } from "@/components/photo-lightbox";
import { prefetchVinImages } from "@/lib/vin-image-cache";
import { cn } from "@/lib/utils";

export type OtherMediaItem = {
  url: string;
  hdUrl?: string | null;
  kind?: "image" | "document" | null;
  label?: string | null;
  source?: string | null;
};

type Props = {
  items: OtherMediaItem[];
  t: (key: string) => string;
  variant?: "report" | "public";
  className?: string;
  delay?: number;
};

function isDocument(item: OtherMediaItem): boolean {
  if (item.kind === "document") return true;
  return /\.(pdf|docx?|xlsx?|pptx?|zip|rtf)(\?|#|$)/i.test(item.url);
}

function sourceLabel(t: (key: string) => string, source: string | null | undefined): string | null {
  const s = (source ?? "").trim().toLowerCase();
  if (!s) return null;
  if (s.includes("inspect")) return t("report_other_media_source_inspection");
  if (s.includes("insurance")) return t("report_other_media_source_insurance");
  return null;
}

export function OtherMediaSection({
  items,
  t,
  variant = "report",
  className,
  delay = 0.145,
}: Props) {
  const cleaned = useMemo(() => {
    const seen = new Set<string>();
    const out: OtherMediaItem[] = [];
    for (const raw of items) {
      const url = typeof raw?.url === "string" ? raw.url.trim() : "";
      if (!url || seen.has(url)) continue;
      seen.add(url);
      out.push({
        url,
        hdUrl: typeof raw.hdUrl === "string" && raw.hdUrl.trim() ? raw.hdUrl.trim() : null,
        kind: raw.kind === "document" ? "document" : "image",
        label: typeof raw.label === "string" && raw.label.trim() ? raw.label.trim() : null,
        source: typeof raw.source === "string" && raw.source.trim() ? raw.source.trim() : null,
      });
    }
    return out;
  }, [items]);

  const imageItems = useMemo(() => cleaned.filter((i) => !isDocument(i)), [cleaned]);
  const documentItems = useMemo(() => cleaned.filter((i) => isDocument(i)), [cleaned]);
  const lightboxPhotos = useMemo(
    () => imageItems.map((i) => i.hdUrl || i.url),
    [imageItems],
  );

  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  if (!cleaned.length) return null;

  const countLabel = t("report_other_media_count").replace("{count}", String(cleaned.length));

  const body = (
    <div className="px-4 py-3 sm:px-5 space-y-3">
      <p className="text-[11px] text-muted-foreground leading-snug">
        {t("report_other_images_documents_note")}
      </p>

      {imageItems.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {imageItems.map((item, i) => {
            const srcHint = sourceLabel(t, item.source);
            return (
              <button
                key={item.url}
                type="button"
                onClick={() => {
                  setLightboxIndex(i);
                  void prefetchVinImages(lightboxPhotos, { centerIndex: i, radius: 1 });
                }}
                className={cn(
                  "group relative aspect-[4/3] overflow-hidden rounded-xl border border-border/60 bg-muted/30",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                )}
              >
                <img
                  src={item.url}
                  alt={item.label || t("report_other_images_documents")}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
                {(item.label || srcHint) ? (
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/65 to-transparent px-2 pb-1.5 pt-5 text-left">
                    <span className="block text-[10px] font-medium text-white/95 truncate">
                      {item.label || srcHint}
                    </span>
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}

      {documentItems.length > 0 ? (
        <ul className="space-y-1.5">
          {documentItems.map((item) => (
            <li key={item.url}>
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-xs font-medium hover:bg-muted/40 transition-colors"
              >
                <FileText className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                <span className="truncate min-w-0">
                  {item.label || t("report_other_media_document")}
                </span>
              </a>
            </li>
          ))}
        </ul>
      ) : null}

      {lightboxIndex !== null && lightboxPhotos.length > 0 ? (
        <PhotoLightbox
          photos={lightboxPhotos}
          index={Math.min(lightboxIndex, lightboxPhotos.length - 1)}
          onClose={() => setLightboxIndex(null)}
          onNav={setLightboxIndex}
        />
      ) : null}
    </div>
  );

  if (variant === "public") {
    return (
      <ReportReveal delay={delay} y={12} className={className}>
        <VinReportSection accent="slate">
          <VinReportSectionHeader
            variant="public"
            icon={Images}
            accent="slate"
            title={t("report_other_images_documents")}
            trailing={
              <Badge variant="secondary" className="text-[11px] sm:text-xs shrink-0">
                {countLabel}
              </Badge>
            }
          />
          {body}
        </VinReportSection>
      </ReportReveal>
    );
  }

  return (
    <ReportReveal delay={delay} y={16} inView className={className}>
      <VinReportSection accent="slate">
        <VinReportSectionHeader
          icon={Images}
          accent="slate"
          title={t("report_other_images_documents")}
          trailing={
            <Badge variant="secondary" className="text-xs shrink-0">
              {countLabel}
            </Badge>
          }
        />
        {body}
      </VinReportSection>
    </ReportReveal>
  );
}
