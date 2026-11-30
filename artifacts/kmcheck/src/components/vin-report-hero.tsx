import { useRef, useState, useCallback, useMemo, useEffect } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Car, ChevronLeft, ChevronRight, Lock, MapPin, ImageOff,
  CheckCircle2, XCircle, Gauge, ShieldCheck, ShieldAlert,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/i18n/context";
import { formatCountryName, countryLabelsFromT, resolveCountryIso2 } from "@/lib/format-country-name";
import { FlagImg } from "@/components/flag-img";
import { formatImageFlagAlt } from "@/lib/flag-alt";
import {
  isVinImageSessionLoaded,
  markVinImageSessionLoaded,
  warmVinImageNeighbors,
} from "@/lib/vin-image-cache";
import { firstAvailablePhotoIndex, nextAvailablePhotoIndex } from "@/lib/report-photos";
import { CarMakeLogo } from "@/components/car-make-logo";
import { resolveCarMakeLogoUrl } from "@/lib/car-make-logo";

export type VinHeroScore = {
  score: string;
  label: string;
  textColor: string;
  bgColor: string;
  borderColor: string;
  /** Hex stroke for the circular score ring. */
  trackColor?: string;
  accentBar?: string;
  accentGlow?: string;
  /** Soft bottom-right wash matching trust tier (green / amber / red). */
  cornerWash?: string;
  /** Numeric score for accent intensity (risk tier animation). */
  riskTier?: "clean" | "caution" | "risk";
};

export type VinHeroSummaryItem = {
  kind: "accidents" | "mileage" | "salvage" | "theft" | "taxi";
  label: string;
  tone: "positive" | "negative" | "neutral" | "muted";
};

type VinReportHeroProps = {
  vehicleTitle: string;
  vin: string;
  country?: string | null;
  trim?: string | null;
  /** Vehicle make — mobile photo badge when a logo is available. */
  make?: string | null;
  photos?: string[];
  /** Per-index CDN→source fallback when Cloudflare URLs fail. */
  photoAlternates?: Array<string | null>;
  /** @deprecated use photos */
  primaryPhoto?: string | null;
  locked?: boolean;
  lockedLabel?: string;
  unlockedLabel?: string;
  scoreData?: VinHeroScore | null;
  summaryItems?: VinHeroSummaryItem[];
  /** Locked preview: structured findings panel in the hero right column (replaces bottom chips). */
  lockedPanel?: React.ReactNode;
  /** @deprecated Accidents moved to status grid; kept for API compat. */
  accidentCount?: number;
  onPhotoClick?: (index: number) => void;
  photoPlaceholderLabel?: string;
  /** Animated radar placeholder while a manual report is being compiled. */
  pendingPhotoScan?: boolean;
  /** Show “can take a couple of hours + email” note under the VIN (pending reports). */
  pendingEta?: boolean;
  children?: React.ReactNode;
  showStatsRow?: boolean;
};

const SUMMARY_ICON: Record<VinHeroSummaryItem["kind"], typeof CheckCircle2> = {
  accidents: CheckCircle2,
  mileage: Gauge,
  salvage: ShieldCheck,
  theft: ShieldAlert,
  taxi: Car,
};

function summaryToneClasses(tone: VinHeroSummaryItem["tone"], kind: VinHeroSummaryItem["kind"]) {
  if (tone === "positive") {
    return {
      row: "text-green-700 dark:text-green-400",
      icon: "text-green-600 dark:text-green-500",
      Icon: CheckCircle2,
    };
  }
  if (tone === "negative") {
    if (kind === "accidents") {
      return {
        row: "text-orange-700 dark:text-orange-400",
        icon: "text-orange-600 dark:text-orange-500",
        Icon: XCircle,
      };
    }
    return {
      row: "text-red-700 dark:text-red-400",
      icon: "text-red-600 dark:text-red-500",
      Icon: XCircle,
    };
  }
  if (tone === "muted") {
    return {
      row: "text-muted-foreground",
      icon: "text-muted-foreground/70",
      Icon: SUMMARY_ICON[kind],
    };
  }
  return {
    row: "text-foreground",
    icon: "text-primary",
    Icon: SUMMARY_ICON[kind],
  };
}

function HeroSummaryList({ items }: { items: VinHeroSummaryItem[] }) {
  return (
    <ul className="hidden sm:flex flex-col gap-2.5 pt-3 print:flex">
      {items.map((item) => {
        const tone = summaryToneClasses(item.tone, item.kind);
        const Icon = item.tone === "positive" || item.tone === "negative" ? tone.Icon : SUMMARY_ICON[item.kind];
        return (
          <li key={item.kind} className={cn("flex items-center gap-2.5 text-sm font-medium", tone.row)}>
            <Icon className={cn("h-4 w-4 shrink-0", tone.icon)} aria-hidden />
            <span className="leading-snug">{item.label}</span>
          </li>
        );
      })}
    </ul>
  );
}

function HeroPhotoPlaceholder({
  vehicleTitle,
  className,
  label,
  pendingScan = false,
  compact = false,
}: {
  vehicleTitle: string;
  className?: string;
  label?: string;
  pendingScan?: boolean;
  /** Shorter empty state on small screens when there are no photos. */
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const reduceMotion = useReducedMotion();

  if (pendingScan) {
    return (
      <div
        className={cn(
          "absolute inset-0 flex flex-col items-center justify-center overflow-hidden bg-muted/40",
          className,
        )}
      >
        <div className="absolute inset-0 bg-muted-foreground/[0.03]" />
        {!reduceMotion && (
          <motion.div
            className="absolute inset-0 bg-gradient-to-r from-transparent via-white/10 dark:via-white/5 to-transparent"
            animate={{ x: ["-100%", "100%"] }}
            transition={{ duration: 4.5, repeat: Infinity, ease: "easeInOut", repeatDelay: 1.2 }}
          />
        )}
        <div className="relative z-[1] flex flex-col items-center justify-center gap-2.5 px-4">
          <Car className="h-11 w-11 sm:h-12 sm:w-12 text-muted-foreground/18" aria-hidden />
          {label ? (
            <p className="text-[11px] sm:text-xs font-medium text-muted-foreground/80 text-center leading-snug">
              {label}
            </p>
          ) : null}
        </div>
        <span className="sr-only">{vehicleTitle}</span>
      </div>
    );
  }

  const title = label ?? t("report_no_photo_archive");

  return (
    <div
      className={cn(
        "absolute inset-0 flex flex-col items-center justify-center gap-2 sm:gap-3 px-4 sm:px-5",
        "bg-gradient-to-br from-muted/80 via-muted/40 to-muted/20",
        className,
      )}
    >
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute border border-dashed border-border/70 rounded-lg sm:rounded-xl",
          compact ? "inset-2" : "inset-2.5 sm:inset-4",
        )}
      />
      <div
        className={cn(
          "relative flex items-center justify-center rounded-xl sm:rounded-2xl bg-background/70 border border-border/60 shadow-sm",
          compact ? "h-8 w-8 sm:h-14 sm:w-14" : "h-9 w-9 sm:h-14 sm:w-14",
        )}
      >
        <ImageOff
          className={cn(
            "text-muted-foreground/55",
            compact ? "h-4 w-4 sm:h-7 sm:w-7" : "h-[1.125rem] w-[1.125rem] sm:h-7 sm:w-7",
          )}
          aria-hidden
        />
      </div>
      <p
        className={cn(
          "relative max-w-[16rem] text-center font-semibold text-muted-foreground tracking-tight leading-snug",
          compact ? "text-[11px] sm:text-sm" : "text-[11px] sm:text-sm",
        )}
      >
        {title}
      </p>
      <span className="sr-only">{vehicleTitle}</span>
    </div>
  );
}

function HeroPhotoFrame({
  src,
  alt,
  className,
  priority = false,
  isActive = true,
  onLoaded,
  onFailed,
}: {
  src: string;
  alt: string;
  className?: string;
  priority?: boolean;
  isActive?: boolean;
  onLoaded?: () => void;
  onFailed?: () => void;
}) {
  const imgRef = useRef<HTMLImageElement>(null);
  const onLoadedRef = useRef(onLoaded);
  const onFailedRef = useRef(onFailed);
  onLoadedRef.current = onLoaded;
  onFailedRef.current = onFailed;
  const [ready, setReady] = useState(() => isVinImageSessionLoaded(src));

  const notifyLoaded = useCallback(() => {
    setReady(true);
    markVinImageSessionLoaded(src);
    onLoadedRef.current?.();
  }, [src]);

  useEffect(() => {
    setReady(isVinImageSessionLoaded(src));
    const img = imgRef.current;
    if (img?.complete && img.naturalWidth > 0) {
      notifyLoaded();
    }
  }, [src, notifyLoaded]);

  /** Stop infinite opacity-0/spinner if the image proxy hangs without onError. */
  useEffect(() => {
    if (!isActive || ready) return;
    const timer = window.setTimeout(() => {
      setReady(false);
      onFailedRef.current?.();
    }, 18_000);
    return () => window.clearTimeout(timer);
  }, [src, isActive, ready]);

  return (
    <img
      ref={imgRef}
      src={src}
      alt={alt}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
      fetchPriority={priority ? "high" : "auto"}
      // Auction/CDN hosts (e.g. import-motor) often 403 when Referer is our site.
      referrerPolicy="no-referrer"
      className={cn(
        "absolute inset-0 w-full h-full object-cover object-[center_62%] transition-opacity duration-150",
        isActive && ready ? "opacity-100" : "opacity-0",
        !isActive && "pointer-events-none",
        className,
      )}
      onLoad={notifyLoaded}
      onError={() => {
        setReady(false);
        onFailedRef.current?.();
      }}
    />
  );
}

type HeroPhotoGalleryProps = {
  photos: string[];
  /** Per-index CDN→source fallback URLs (same length as photos when present). */
  photoAlternates?: Array<string | null>;
  photoIdx: number;
  onIndexChange: (next: number) => void;
  vehicleTitle: string;
  make?: string | null;
  locked: boolean;
  lockedLabel?: string;
  photoClickable: boolean;
  onPhotoClick?: (index: number) => void;
  className?: string;
  photoPlaceholderLabel?: string;
  pendingPhotoScan?: boolean;
};

/**
 * Mobile-only make mark (hero gallery only — not lightbox).
 * Soft white/grey plate, logo centered; shows with or without photos.
 */
function HeroMakeLogoBadge({ make }: { make?: string | null }) {
  if (!make || !resolveCarMakeLogoUrl(make)) return null;
  return (
    <div
      className={cn(
        "absolute top-9 right-3 z-10 pointer-events-none sm:hidden print:hidden",
        "flex h-10 w-10 items-center justify-center rounded-xl",
        "bg-white/88 dark:bg-zinc-100/90 backdrop-blur-[2px]",
        "ring-1 ring-black/[0.06] shadow-sm shadow-black/10",
      )}
      aria-hidden
    >
      <CarMakeLogo
        make={make}
        alt={make}
        plain
        showFallback={false}
        className="h-8 w-8"
        imgClassName="max-h-[85%] max-w-[85%] object-contain"
      />
    </div>
  );
}

function HeroPhotoGallery({
  photos,
  photoAlternates,
  photoIdx,
  onIndexChange,
  vehicleTitle,
  make,
  locked,
  lockedLabel,
  photoClickable,
  onPhotoClick,
  className,
  photoPlaceholderLabel,
  pendingPhotoScan = false,
}: HeroPhotoGalleryProps) {
  const { t } = useTranslation();
  const touchX = useRef(0);
  const [urlOverrides, setUrlOverrides] = useState<Record<number, string>>({});
  const effectivePhotos = useMemo(
    () => photos.map((url, i) => urlOverrides[i] ?? url),
    [photos, urlOverrides],
  );
  const currentPhoto = effectivePhotos[photoIdx] ?? effectivePhotos[0] ?? null;
  const showNav = photos.length > 1 && !locked;
  const emptyCompact = photos.length === 0 && !pendingPhotoScan;
  const photoFrameClass = emptyCompact
    ? "aspect-[2.4/1] max-h-[120px] sm:aspect-auto sm:max-h-none sm:min-h-full sm:h-full"
    : "aspect-[4/3] max-h-[250px] sm:aspect-auto sm:max-h-none sm:min-h-full sm:h-full";
  const bufferIndices = useMemo(() => {
    const n = photos.length;
    if (n === 0) return [];
    if (n === 1) return [0];
    const prev = (photoIdx - 1 + n) % n;
    const next = (photoIdx + 1) % n;
    return [...new Set([prev, photoIdx, next])];
  }, [photoIdx, photos.length]);
  const photosKey = photos.join("\0") + "\0" + (photoAlternates ?? []).join("\0");
  const [loadedByUrl, setLoadedByUrl] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    photos.forEach((url) => {
      if (isVinImageSessionLoaded(url)) init[url] = true;
    });
    return init;
  });
  const [failedByUrl, setFailedByUrl] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setUrlOverrides({});
    setLoadedByUrl((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const url of photos) {
        if (isVinImageSessionLoaded(url) && !next[url]) {
          next[url] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    // Only clear failures when the photo list identity (URLs) actually changes.
    setFailedByUrl({});
  }, [photosKey]); // eslint-disable-line react-hooks/exhaustive-deps -- photosKey tracks URL identity

  useEffect(() => {
    if (locked || effectivePhotos.length === 0) return;
    void warmVinImageNeighbors(effectivePhotos, photoIdx, 1);
  }, [locked, photosKey, photoIdx, effectivePhotos]);

  const markLoadedUrl = useCallback((url: string) => {
    setLoadedByUrl((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
    setFailedByUrl((prev) => {
      if (!prev[url]) return prev;
      const next = { ...prev };
      delete next[url];
      return next;
    });
  }, []);

  const markFailedUrl = useCallback((url: string) => {
    setFailedByUrl((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  }, []);

  const handlePhotoFailed = useCallback(
    (index: number, url: string) => {
      const alt = photoAlternates?.[index];
      if (
        alt
        && alt !== url
        && urlOverrides[index] !== alt
        && !failedByUrl[alt]
      ) {
        setUrlOverrides((prev) => ({ ...prev, [index]: alt }));
        return;
      }
      markFailedUrl(url);
    },
    [photoAlternates, urlOverrides, failedByUrl, markFailedUrl],
  );

  // Primary (or current) image dead / not mirrored yet → try skip to next working slot.
  useEffect(() => {
    if (effectivePhotos.length === 0) return;
    if (locked) return;
    const current = effectivePhotos[photoIdx];
    if (!current || !failedByUrl[current]) return;
    const next = nextAvailablePhotoIndex(effectivePhotos, photoIdx, failedByUrl, 1);
    if (next != null && next !== photoIdx) onIndexChange(next);
  }, [failedByUrl, photoIdx, effectivePhotos, locked, onIndexChange]);

  const go = useCallback(
    (nextRaw: number) => {
      if (effectivePhotos.length === 0) return;
      // Call sites pass photoIdx±1 (may be -1 or length when wrapping).
      const dir: 1 | -1 = nextRaw >= photoIdx ? 1 : -1;
      const available = nextAvailablePhotoIndex(effectivePhotos, photoIdx, failedByUrl, dir);
      if (available == null || available === photoIdx) return;
      onIndexChange(available);
    },
    [photoIdx, effectivePhotos, onIndexChange, failedByUrl],
  );

  const navBtnClass =
    "absolute top-1/2 -translate-y-1/2 flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-full bg-black/55 sm:bg-background/90 backdrop-blur-sm border border-white/25 sm:border shadow-sm text-white sm:text-foreground hover:bg-black/70 sm:hover:bg-background active:scale-95 z-10 print:hidden";

  if (locked) {
    const previewIdx = firstAvailablePhotoIndex(effectivePhotos, failedByUrl, 0);
    const previewSrc = previewIdx != null ? (effectivePhotos[previewIdx] ?? null) : null;
    const previewReady = previewSrc
      ? loadedByUrl[previewSrc] && !failedByUrl[previewSrc]
      : false;

    return (
      <div
        className={cn(
          "relative w-full overflow-hidden bg-muted/40 print-vin-hero-photo",
          photoFrameClass,
          className,
        )}
      >
        {previewSrc && !failedByUrl[previewSrc] ? (
          <>
            {!previewReady && (
              <div className="absolute inset-0 z-[1] flex items-center justify-center bg-muted/55 pointer-events-none">
                <div className="h-7 w-7 rounded-full border-2 border-muted-foreground/25 border-t-muted-foreground/70 animate-spin" />
              </div>
            )}
            <HeroPhotoFrame
              src={previewSrc}
              alt={vehicleTitle}
              priority
              isActive
              onLoaded={() => markLoadedUrl(previewSrc)}
              onFailed={() => handlePhotoFailed(previewIdx ?? 0, previewSrc)}
              className="z-[2] blur-[2.5px] scale-[1.02] select-none"
            />
          </>
        ) : (
          <HeroPhotoPlaceholder
            vehicleTitle={vehicleTitle}
            label={photoPlaceholderLabel}
            pendingScan={pendingPhotoScan}
            compact={emptyCompact}
          />
        )}

        {lockedLabel && (
          <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-full bg-background/95 border border-border/80 shadow-md px-2.5 py-1 print:hidden z-10">
            <Lock className="h-3 w-3 text-primary" />
            <span className="text-[10px] font-semibold text-foreground/80">{lockedLabel}</span>
          </div>
        )}
        <HeroMakeLogoBadge make={make} />
        <div
          className="absolute inset-x-0 bottom-0 z-[3] pointer-events-none h-14 bg-gradient-to-t from-black/25 via-black/5 to-transparent print:hidden"
          aria-hidden
        />
      </div>
    );
  }

  return (
    <div
      className={cn(
        "relative w-full overflow-hidden bg-muted/40 print-vin-hero-photo group/gallery",
        photoFrameClass,
        photoClickable && "cursor-zoom-in",
        className,
      )}
      onClick={photoClickable ? () => onPhotoClick?.(photoIdx) : undefined}
      onTouchStart={showNav ? (e) => { touchX.current = e.touches[0].clientX; } : undefined}
      onTouchEnd={showNav ? (e) => {
        const dx = e.changedTouches[0].clientX - touchX.current;
        if (Math.abs(dx) > 40) go(photoIdx + (dx < 0 ? 1 : -1));
      } : undefined}
    >
      {currentPhoto && !failedByUrl[currentPhoto] ? (
        <>
          {!loadedByUrl[currentPhoto] && (
            <div className="absolute inset-0 z-[3] flex items-center justify-center bg-muted/55 dark:bg-muted/45 pointer-events-none">
              <div className="h-8 w-8 rounded-full border-2 border-muted-foreground/30 border-t-muted-foreground/80 animate-spin" />
            </div>
          )}
          {bufferIndices.map((i) => {
            const url = effectivePhotos[i];
            if (!url || failedByUrl[url]) return null;
            const isActive = i === photoIdx;
            return (
              <HeroPhotoFrame
                key={`${i}-${url}`}
                src={url}
                alt={isActive ? vehicleTitle : ""}
                priority={isActive}
                isActive={isActive}
                onLoaded={() => markLoadedUrl(url)}
                onFailed={() => handlePhotoFailed(i, url)}
                className={cn(
                  isActive ? "z-[2] group-hover/gallery:scale-[1.02] transition-transform duration-300" : "z-[1]",
                )}
              />
            );
          })}
        </>
      ) : (
        <HeroPhotoPlaceholder
          vehicleTitle={vehicleTitle}
          label={photoPlaceholderLabel}
          pendingScan={pendingPhotoScan}
          compact={emptyCompact}
        />
      )}

      {locked && lockedLabel && (
        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-full bg-background/95 border shadow-sm px-2.5 py-1 print:hidden z-10">
          <Lock className="h-3 w-3 text-muted-foreground" />
          <span className="text-[10px] font-medium text-muted-foreground">{lockedLabel}</span>
        </div>
      )}

      <HeroMakeLogoBadge make={make} />

      {photos.length > 0 && (
        <div className="absolute top-2.5 left-2.5 pointer-events-none z-10 print:hidden">
          <div className="rounded-full bg-black/50 backdrop-blur-sm px-2.5 py-1 text-[10px] font-medium text-white/95 tabular-nums">
            {`${photoIdx + 1}/${photos.length}`}
          </div>
        </div>
      )}

      {showNav && (
        <>
          <button
            type="button"
            aria-label={t("vin_hero_prev_photo")}
            className={cn(navBtnClass, "left-2")}
            onClick={(e) => { e.stopPropagation(); go(photoIdx - 1); }}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label={t("vin_hero_next_photo")}
            className={cn(navBtnClass, "right-2")}
            onClick={(e) => { e.stopPropagation(); go(photoIdx + 1); }}
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          <div className="absolute bottom-2.5 inset-x-0 flex justify-center gap-1.5 pointer-events-none z-10 print:hidden">
            {photos.map((_, i) => (
              <button
                key={i}
                type="button"
                aria-label={`${t("vin_hero_go_to_photo")} ${i + 1}`}
                aria-current={i === photoIdx ? "true" : undefined}
                className={cn(
                  "h-1.5 rounded-full transition-all duration-200 pointer-events-auto",
                  i === photoIdx ? "w-5 bg-white shadow-sm" : "w-1.5 bg-white/50 hover:bg-white/70",
                )}
                onClick={(e) => { e.stopPropagation(); onIndexChange(i); }}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function resolveScoreTier(scoreData: VinHeroScore): "clean" | "caution" | "risk" {
  if (scoreData.riskTier) return scoreData.riskTier;
  const n = parseFloat(scoreData.score);
  if (Number.isFinite(n) && n >= 8) return "clean";
  if (Number.isFinite(n) && n >= 6) return "caution";
  return "risk";
}

function HeroScoreBadge({ scoreData }: { scoreData: VinHeroScore }) {
  const tier = resolveScoreTier(scoreData);
  const scoreNum = parseFloat(scoreData.score);
  const pct = Number.isFinite(scoreNum) ? Math.max(0, Math.min(100, (scoreNum / 10) * 100)) : 0;
  const r = 15;
  const c = 2 * Math.PI * r;
  const dash = (pct / 100) * c;
  const stroke = scoreData.trackColor
    ?? (tier === "clean" ? "#16a34a" : tier === "caution" ? "#d97706" : "#dc2626");

  return (
    <div
      className={cn(
        "flex min-w-[4rem] sm:min-w-[3.75rem] flex-col items-center gap-0.5",
        "rounded-xl border px-2 py-1.5",
        scoreData.bgColor,
        scoreData.borderColor,
      )}
    >
      <div className="relative flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center">
        <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden>
          <circle cx="20" cy="20" r={r} fill="none" className="stroke-muted-foreground/12" strokeWidth="3" />
          <circle
            cx="20"
            cy="20"
            r={r}
            fill="none"
            stroke={stroke}
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray={`${dash} ${c}`}
          />
        </svg>
        <span className={cn("relative text-[15px] sm:text-sm font-bold tabular-nums leading-none", scoreData.textColor)}>
          {scoreData.score}
        </span>
      </div>
      <p className={cn("text-[9px] font-semibold leading-tight text-center max-w-[4.5rem]", scoreData.textColor)}>
        {scoreData.label}
      </p>
    </div>
  );
}

export function VinReportHero({
  vehicleTitle,
  vin,
  country,
  trim,
  make,
  photos: photosProp,
  photoAlternates,
  primaryPhoto,
  locked = false,
  lockedLabel,
  unlockedLabel,
  scoreData,
  summaryItems,
  accidentCount = 0,
  onPhotoClick,
  photoPlaceholderLabel,
  pendingPhotoScan = false,
  pendingEta = false,
  showStatsRow = true,
  lockedPanel,
  children,
}: VinReportHeroProps) {
  const { t, language } = useTranslation();
  const photos = (photosProp?.length ? photosProp : primaryPhoto ? [primaryPhoto] : []).filter(Boolean);
  const [photoIdx, setPhotoIdx] = useState(0);
  const photoClickable = !!onPhotoClick && photos.length > 0 && !locked;
  const displayCountry = country
    ? formatCountryName(country, language, countryLabelsFromT(t))
    : null;
  const countryFlagCode = resolveCountryIso2(country)?.toLowerCase() ?? null;
  const displayTrim = trim?.trim() || null;
  const showDesktopSummary = !!summaryItems?.length;
  const showScoreAccent = !locked && scoreData?.accentBar;
  const isRiskAccent = scoreData?.riskTier === "risk" || (scoreData && parseFloat(scoreData.score) < 6);
  const useLockedPanel = locked && !!lockedPanel;

  return (
    <div
      className={cn(
        "vin-report-hero relative overflow-hidden rounded-2xl border border-border/70 bg-card",
        "shadow-sm dark:shadow-[0_4px_20px_-8px_rgba(0,0,0,0.4)]",
        "print:shadow-none",
      )}
    >
      {showScoreAccent ? (
        <>
          <div
            className={cn(
              "absolute inset-x-0 top-0 z-20 h-[2px] bg-gradient-to-r",
              scoreData.accentBar,
              isRiskAccent && "vin-hero-accent-risk",
            )}
            aria-hidden
          />
          {/* Soft top lightening — CSS gradient only (no blur / shadow / animation) */}
          <div
            className={cn(
              "pointer-events-none absolute inset-x-0 top-0 z-10 h-8 bg-gradient-to-b print:hidden",
              scoreData.accentGlow,
            )}
            aria-hidden
          />
        </>
      ) : (
        <div
          aria-hidden
          className="absolute inset-x-0 top-0 z-20 h-px bg-gradient-to-r from-transparent via-border to-transparent print:hidden"
        />
      )}
      {/* Trust-tier corner wash — green / amber / red, kept very soft */}
      {!locked && scoreData?.cornerWash ? (
        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-0 z-[1] print:hidden",
            scoreData.cornerWash,
          )}
        />
      ) : null}
      <div className="relative z-[2] sm:grid sm:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] sm:items-stretch">
        {/* Left — photo gallery */}
        <div className="flex min-h-0 flex-col bg-muted/25 p-0.5 sm:border-r border-border/50 print:bg-muted/20 sm:self-stretch">
          <HeroPhotoGallery
            photos={photos}
            photoAlternates={photoAlternates}
            photoIdx={photoIdx}
            onIndexChange={setPhotoIdx}
            vehicleTitle={vehicleTitle}
            make={make}
            locked={locked}
            lockedLabel={lockedLabel}
            photoClickable={photoClickable}
            onPhotoClick={onPhotoClick}
            photoPlaceholderLabel={photoPlaceholderLabel}
            pendingPhotoScan={pendingPhotoScan}
            className="sm:flex-1 rounded-[3px] overflow-hidden"
          />
        </div>

        {/* Right — vehicle details + status badges */}
        <div className="flex flex-col min-w-0">
          <div className="px-3 sm:px-5 py-3 sm:py-5 flex-1 print:py-2 print:px-3">
            <div className="mb-1">
              {unlockedLabel && !locked && (
                <Badge
                  variant="outline"
                  className="mb-2 text-[10px] font-semibold border-primary/25 text-primary bg-primary/[0.07] print:hidden"
                >
                  {unlockedLabel}
                </Badge>
              )}
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h1 className="text-xl sm:text-2xl lg:text-[1.65rem] font-bold tracking-tight text-foreground leading-tight">
                    {vehicleTitle}
                  </h1>
                  {displayTrim ? (
                    <p className="mt-1.5 text-sm text-muted-foreground leading-snug">
                      {displayTrim}
                    </p>
                  ) : null}
                </div>
                {scoreData ? (
                  <div className="shrink-0 self-center">
                    <HeroScoreBadge scoreData={scoreData} />
                  </div>
                ) : null}
              </div>
              <div
                className={cn(
                  "mt-2.5 inline-flex max-w-full items-center gap-2 rounded-lg border border-border/70",
                  "bg-muted/30 px-2.5 py-1.5 shadow-[inset_0_1px_0_0_hsl(var(--foreground)/0.03)]",
                )}
              >
                <span className="shrink-0 rounded-md bg-background/80 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.14em] text-muted-foreground ring-1 ring-border/60">
                  {t("vin")}
                </span>
                <span className="min-w-0 truncate font-mono text-[11px] sm:text-xs tracking-[0.12em] text-foreground/90 select-all">
                  {vin}
                </span>
              </div>
              {pendingEta ? (
                <div className="mt-3.5 pt-3.5 border-t border-border/50 max-w-md">
                  <div className="rounded-lg border border-sky-500/20 bg-sky-500/[0.06] px-3 py-2.5">
                    <p className="text-sm sm:text-[15px] font-medium text-foreground leading-snug">
                      {t("pending_report_eta_title")}
                    </p>
                    <p className="mt-1 text-xs sm:text-sm text-muted-foreground leading-relaxed">
                      {t("pending_report_eta_body")}
                    </p>
                  </div>
                </div>
              ) : null}
            </div>

            {(() => {
              const showOriginChip = Boolean(displayCountry && !children);
              const showSummary = Boolean(showDesktopSummary && !useLockedPanel && !children);
              const showLocked = Boolean(useLockedPanel);
              if (!showOriginChip && !showSummary && !showLocked) return null;
              return (
                <div className="space-y-2 pt-3 mt-3 border-t border-border/50">
                  {showOriginChip && (
                    <div className="pt-0.5">
                      <div
                        className={cn(
                          "group inline-flex max-w-full items-center gap-2.5 rounded-xl border border-border/60",
                          "bg-gradient-to-r from-muted/50 via-muted/30 to-transparent",
                          "pl-1.5 pr-3 py-1.5 shadow-[inset_0_1px_0_0_hsl(var(--foreground)/0.04)]",
                        )}
                      >
                        <span
                          className={cn(
                            "relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg",
                            "bg-background ring-1 ring-border/60 shadow-sm",
                          )}
                        >
                          {countryFlagCode ? (
                            <FlagImg
                              code={countryFlagCode}
                              size={22}
                              className="rounded-sm"
                              alt={formatImageFlagAlt(displayCountry!, t)}
                            />
                          ) : (
                            <MapPin className="h-3.5 w-3.5 text-primary/80" />
                          )}
                        </span>
                        <span className="min-w-0 flex flex-col gap-0.5">
                          <span className="flex items-center gap-1 text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                            <MapPin className="h-2.5 w-2.5 shrink-0 opacity-70" />
                            {t("country")}
                          </span>
                          <span className="truncate text-sm font-bold tracking-tight text-foreground leading-none">
                            {displayCountry}
                          </span>
                        </span>
                      </div>
                    </div>
                  )}
                  {showSummary ? <HeroSummaryList items={summaryItems!} /> : null}
                  {showLocked ? lockedPanel : null}
                </div>
              );
            })()}
          </div>

          {!useLockedPanel && showStatsRow ? (
          <div
            className={cn(
              "px-2.5 sm:px-5 pb-3 sm:pb-5 pt-2.5 bg-muted/15 border-t border-border/40 vin-hero-stats",
              "w-full min-w-0",
              "print:py-1.5 print:px-2",
            )}
          >
            {children}
          </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
