import type { ReactNode, SVGProps } from "react";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/i18n/context";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

type MarkProps = SVGProps<SVGSVGElement> & { title?: string };

/**
 * Custom loyalty ladder marks (L0–L5).
 * One geometric language: ring → inner mark → dual ring → crest.
 * Stroke-only, currentColor — reads as product UI, not game badges.
 */
function LevelMarkSvg({
  children,
  className,
  title,
  ...props
}: MarkProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden={title ? undefined : true}
      role={title ? "img" : undefined}
      className={cn("shrink-0", className)}
      {...props}
    >
      {title ? <title>{title}</title> : null}
      {children}
    </svg>
  );
}

/** L0 — open ring (starting / no progress) */
function MarkL0(props: MarkProps) {
  return (
    <LevelMarkSvg {...props}>
      <circle cx="12" cy="12" r="7.25" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.55" />
    </LevelMarkSvg>
  );
}

/** L1 — ring + center point */
function MarkL1(props: MarkProps) {
  return (
    <LevelMarkSvg {...props}>
      <circle cx="12" cy="12" r="7.25" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" />
    </LevelMarkSvg>
  );
}

/** L2 — ring + horizontal bar */
function MarkL2(props: MarkProps) {
  return (
    <LevelMarkSvg {...props}>
      <circle cx="12" cy="12" r="7.25" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8.25 12h7.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </LevelMarkSvg>
  );
}

/** L3 — ring + chevron (rising) */
function MarkL3(props: MarkProps) {
  return (
    <LevelMarkSvg {...props}>
      <circle cx="12" cy="12" r="7.25" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M8.5 13.25 12 9.75l3.5 3.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </LevelMarkSvg>
  );
}

/** L4 — dual ring + diamond */
function MarkL4(props: MarkProps) {
  return (
    <LevelMarkSvg {...props}>
      <circle cx="12" cy="12" r="7.25" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="12" cy="12" r="4.6" stroke="currentColor" strokeWidth="1.25" strokeOpacity="0.7" />
      <path
        d="M12 9.4 14.6 12 12 14.6 9.4 12z"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
    </LevelMarkSvg>
  );
}

/** L5 — dual ring + filled crest (floor / Max) */
function MarkL5(props: MarkProps) {
  return (
    <LevelMarkSvg {...props}>
      <circle cx="12" cy="12" r="7.25" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="12" cy="12" r="4.85" stroke="currentColor" strokeWidth="1.25" />
      <path
        d="M12 8.85 14.85 12 12 15.15 9.15 12z"
        fill="currentColor"
        fillOpacity="0.92"
      />
    </LevelMarkSvg>
  );
}

const LEVEL_MARKS = [MarkL0, MarkL1, MarkL2, MarkL3, MarkL4, MarkL5] as const;

export function loyaltyLevelIcon(level: number) {
  const idx = Math.max(0, Math.min(5, Math.floor(level)));
  return LEVEL_MARKS[idx] ?? MarkL0;
}

export function LoyaltyLevelMark({
  level,
  className,
  ...props
}: MarkProps & { level: number }) {
  const Icon = loyaltyLevelIcon(level);
  return <Icon className={className} {...props} />;
}

export function useLoyaltyLevelLabel(level: number): string {
  const { t } = useTranslation();
  const n = Math.max(0, Math.min(5, Math.floor(level)));
  if (n >= 5) return t("loyalty_level_max").replace("{n}", String(n));
  return t("loyalty_level").replace("{n}", String(n));
}

export function LoyaltyLevelBadge({
  level,
  label,
  className,
  tooltip,
  size = "md",
}: {
  level: number;
  label?: string;
  className?: string;
  /** Optional hover/focus explanation (e.g. pricing page). */
  tooltip?: string;
  size?: "sm" | "md";
}) {
  const resolved = useLoyaltyLevelLabel(level);
  const text = label ?? resolved;
  const Icon = loyaltyLevelIcon(level);
  const atMax = level >= 5;
  const iconSize = size === "sm" ? "h-3 w-3" : "h-3.5 w-3.5";

  const badge = (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full font-semibold tracking-wide",
        size === "sm" ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-1 text-[11px]",
        atMax
          ? "bg-amber-400 text-amber-950"
          : "bg-white/20 text-white backdrop-blur-sm",
        tooltip && "cursor-help",
        className,
      )}
    >
      <Icon className={cn(iconSize, "opacity-95")} aria-hidden />
      <span>{text}</span>
    </span>
  );

  if (!tooltip) return badge;

  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            className="inline-flex outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-full"
          >
            {badge}
          </button>
        </TooltipTrigger>
        <TooltipContent
          side="bottom"
          className="max-w-[16rem] text-left leading-snug bg-foreground text-background"
        >
          {tooltip}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** Compact step chip for the ladder (icon + price). */
export function LoyaltyStepChip({
  level,
  price,
  status,
  fmtPrice,
  currentLabel,
}: {
  level: number;
  price: number;
  status: "done" | "current" | "upcoming";
  fmtPrice: (n: number) => string;
  currentLabel: string;
}) {
  const Icon = loyaltyLevelIcon(level);
  const isCurrent = status === "current";
  const isDone = status === "done";

  return (
    <li
      className={cn(
        "relative flex flex-col items-center gap-1 rounded-xl border px-1 py-2 sm:px-1.5 sm:py-2.5 text-center transition-colors",
        isCurrent && "border-emerald-500/60 bg-emerald-500/12 ring-1 ring-emerald-500/20",
        isDone && "border-emerald-500/20 bg-emerald-500/[0.06]",
        status === "upcoming" && "border-border/50 bg-muted/20",
      )}
    >
      <span
        className={cn(
          "flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-full",
          isCurrent && "bg-emerald-600 text-white shadow-sm shadow-emerald-600/25",
          isDone && "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
          status === "upcoming" && "bg-muted text-muted-foreground",
        )}
        aria-hidden
      >
        <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
      </span>
      <p
        className={cn(
          "text-[10px] sm:text-[11px] font-bold tabular-nums leading-none",
          isCurrent ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {fmtPrice(price)}
      </p>
      {isCurrent ? (
        <span className="text-[8px] sm:text-[9px] font-semibold text-emerald-700 dark:text-emerald-400 leading-tight px-0.5">
          {currentLabel}
        </span>
      ) : (
        <span className="h-[10px]" aria-hidden />
      )}
    </li>
  );
}
