import type { ReactNode } from "react";
import { Link } from "wouter";
import type { LoyaltySnapshot } from "@workspace/api-client-react";
import { motion, useReducedMotion } from "framer-motion";
import { Check, ChevronRight, Infinity, Sparkles, TrendingDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/i18n/context";
import {
  LoyaltyLevelBadge,
  loyaltyLevelCode,
  useLoyaltyLevelLabel,
} from "@/components/loyalty-level-badge";
import { dashboardPath } from "@/lib/dashboard-nav";
import { Button } from "@/components/ui/button";
import { useLightMotion } from "@/hooks/use-light-motion";

/** Purchases needed from Level 0 to Max (floor). */
const PURCHASES_TO_MAX = 5;

type FmtPrice = (n: number) => ReactNode;

/** Inject a priced React node into an i18n template that contains `{token}`. */
function withPriceToken(template: string, token: string, priceNode: ReactNode): ReactNode {
  const parts = template.split(token);
  if (parts.length === 1) return template;
  return (
    <>
      {parts[0]}
      {priceNode}
      {parts.slice(1).join(token)}
    </>
  );
}

/** Compact one-row strip for the reports dashboard — links to the loyalty page. */
export function LoyaltyCompactStrip({
  loyalty,
  fmtPrice,
  fmtDiscount,
  language,
  className,
}: {
  loyalty: LoyaltySnapshot;
  fmtPrice: FmtPrice;
  /** Whole-euro discounts without `.00` (falls back to fmtPrice). */
  fmtDiscount?: FmtPrice;
  language: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const savings = Math.max(0, loyalty.catalogSalePrice - loyalty.nextPrice);
  const isFirstReport = loyalty.progress <= 0;
  const formatDiscount = fmtDiscount ?? fmtPrice;

  return (
    <Link
      href={dashboardPath(language, "loyalty")}
      className={cn(
        "group flex items-center gap-2.5 sm:gap-3 rounded-xl border border-emerald-500/20",
        "bg-emerald-500/[0.06] px-3 py-2.5 sm:px-3.5 sm:py-3",
        "hover:border-emerald-500/35 hover:bg-emerald-500/[0.09] transition-colors",
        className,
      )}
    >
      <LoyaltyLevelBadge
        level={loyalty.level}
        size="sm"
        className={cn(
          "shrink-0",
          loyalty.level >= 5
            ? "bg-amber-400 text-amber-950"
            : "bg-emerald-600 text-white",
        )}
      />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold tracking-tight truncate">
          {withPriceToken(
            t(isFirstReport ? "loyalty_first_report" : "loyalty_next_report"),
            "{price}",
            fmtPrice(loyalty.nextPrice),
          )}
        </p>
        <p className="text-[11px] text-muted-foreground truncate">
          {loyalty.atFloor
            ? t("loyalty_floor_locked")
            : savings > 0.009
              ? withPriceToken(t("loyalty_saving_vs_start"), "{amount}", formatDiscount(savings))
              : t("loyalty_subtitle")}
        </p>
      </div>
      <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
        <span className="hidden sm:inline">{t("loyalty_strip_cta")}</span>
        <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}

function HorizontalLevelNode({
  level,
  price,
  status,
  fmtPrice,
  currentLabel,
  reduceMotion,
  index,
}: {
  level: number;
  price: number;
  status: "done" | "current" | "upcoming";
  fmtPrice: FmtPrice;
  currentLabel: string;
  reduceMotion: boolean;
  index: number;
}) {
  const fullLabel = useLoyaltyLevelLabel(level);
  const code = loyaltyLevelCode(level);
  const isCurrent = status === "current";
  const isDone = status === "done";
  const isMax = level >= PURCHASES_TO_MAX;

  return (
    <motion.li
      initial={reduceMotion ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: reduceMotion ? 0 : 0.04 * index, duration: 0.28 }}
      className="relative z-[1] flex flex-1 min-w-0 flex-col items-center text-center"
      title={fullLabel}
    >
      <motion.span
        className={cn(
          "flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border-2 text-[10px] sm:text-[11px] font-bold tabular-nums",
          isDone && "border-emerald-500 bg-emerald-500 text-white",
          isCurrent && !isMax && "border-emerald-500 bg-emerald-600 text-white shadow-md shadow-emerald-600/25 ring-4 ring-emerald-500/15",
          isCurrent && isMax && "border-amber-400 bg-amber-400 text-amber-950 shadow-md shadow-amber-400/25 ring-4 ring-amber-400/20",
          status === "upcoming" && "border-border bg-background text-muted-foreground",
          isDone && isMax && "border-amber-400 bg-amber-400 text-amber-950",
        )}
        aria-label={fullLabel}
      >
        {isDone ? <Check className="h-3.5 w-3.5 sm:h-4 sm:w-4" strokeWidth={2.5} /> : code}
      </motion.span>

      <p
        className={cn(
          "mt-2.5 text-sm sm:text-base font-bold leading-none tracking-tight",
          isCurrent ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {fmtPrice(price)}
      </p>

      <p className="mt-1.5 hidden sm:block text-[11px] font-medium text-muted-foreground truncate max-w-full px-0.5">
        {fullLabel}
      </p>

      {isCurrent ? (
        <span className="mt-1.5 inline-flex rounded-full bg-emerald-600 px-1.5 py-0.5 text-[8px] sm:text-[9px] font-semibold text-white leading-none">
          {currentLabel}
        </span>
      ) : (
        <span className="mt-1.5 h-[14px]" aria-hidden />
      )}
    </motion.li>
  );
}

/** Full-width horizontal price path (L0 → Max). */
function HorizontalLoyaltyPath({
  timeline,
  progress,
  fmtPrice,
  reduceMotion,
}: {
  timeline: LoyaltySnapshot["timeline"];
  progress: number;
  fmtPrice: FmtPrice;
  reduceMotion: boolean;
}) {
  const { t } = useTranslation();
  const have = Math.min(Math.max(0, progress), PURCHASES_TO_MAX);
  // Fill spans the connectors between 6 nodes (5 segments).
  const fillPct = (have / PURCHASES_TO_MAX) * 100;

  return (
    <div className="rounded-2xl border border-border/60 bg-card/40 px-2.5 py-4 sm:px-4 sm:py-5">
      <div className="relative">
        {/* Track behind nodes — full width */}
        <div
          className="pointer-events-none absolute left-[8%] right-[8%] top-[18px] sm:top-[20px] h-0.5 rounded-full bg-border/70"
          aria-hidden
        >
          <motion.div
            className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-emerald-500 to-amber-400"
            initial={reduceMotion ? false : { width: 0 }}
            animate={{ width: `${fillPct}%` }}
            transition={{ duration: reduceMotion ? 0 : 0.65, ease: [0.22, 1, 0.36, 1] }}
          />
        </div>

        <ol className="relative flex w-full items-start justify-between gap-0">
          {timeline.map((step, index) => (
            <HorizontalLevelNode
              key={step.level}
              level={step.level}
              price={step.price}
              status={step.status}
              fmtPrice={fmtPrice}
              currentLabel={t("loyalty_you_are_here")}
              reduceMotion={reduceMotion}
              index={index}
            />
          ))}
        </ol>
      </div>
    </div>
  );
}

/** Full loyalty explanation page content. */
export function LoyaltyPageContent({
  loyalty,
  fmtPrice,
  fmtDiscount,
  fmtTimeline,
  language,
}: {
  loyalty: LoyaltySnapshot;
  fmtPrice: FmtPrice;
  fmtDiscount?: FmtPrice;
  /** Step prices on the path — keep classic smaller/faded cents when set. */
  fmtTimeline?: FmtPrice;
  language: string;
}) {
  const { t } = useTranslation();
  const light = useLightMotion();
  const prefersReduced = useReducedMotion();
  const reduceMotion = Boolean(light || prefersReduced);
  const savings = Math.max(0, loyalty.catalogSalePrice - loyalty.nextPrice);
  const floorPrice = loyalty.timeline[loyalty.timeline.length - 1]?.price ?? loyalty.nextPrice;
  const have = Math.min(loyalty.progress, PURCHASES_TO_MAX);
  const isFirstReport = loyalty.progress <= 0;
  const formatDiscount = fmtDiscount ?? fmtPrice;
  const formatTimeline = fmtTimeline ?? fmtPrice;

  return (
    <div className="space-y-6">
      {/* Hero — price-forward, quieter than the reports strip */}
      <section className="rounded-2xl border border-border/60 bg-card/40 px-5 py-5 sm:px-6 sm:py-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <LoyaltyLevelBadge
            level={loyalty.level}
            className={cn(
              loyalty.level >= 5
                ? "bg-amber-400 text-amber-950"
                : "bg-emerald-600 text-white",
            )}
          />
          {loyalty.atFloor ? (
            <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
              {t("loyalty_floor_locked")}
            </span>
          ) : (
            <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
              {t("loyalty_overall_progress")
                .replace("{have}", String(have))
                .replace("{need}", String(PURCHASES_TO_MAX))}
            </span>
          )}
        </div>

        <p className="text-xs font-medium text-muted-foreground mb-1.5">
          {t(isFirstReport ? "loyalty_first_label" : "loyalty_next_label")}
        </p>
        <p className="text-4xl sm:text-[2.75rem] font-black tracking-tight leading-none">
          {fmtPrice(loyalty.nextPrice)}
          <span className="ml-2 text-sm font-medium text-muted-foreground align-baseline">
            {t("per_report")}
          </span>
        </p>
        {savings > 0.009 && (
          <p className="mt-3 text-sm text-emerald-700 dark:text-emerald-400 font-medium">
            {withPriceToken(t("loyalty_saving_vs_start"), "{amount}", formatDiscount(savings))}
          </p>
        )}
      </section>

      {/* Horizontal path */}
      <section className="space-y-3">
        <div>
          <h2 className="text-base sm:text-lg font-bold">{t("loyalty_path_title")}</h2>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            {t("loyalty_path_subtitle")}
          </p>
        </div>

        <HorizontalLoyaltyPath
          timeline={loyalty.timeline}
          progress={loyalty.progress}
          fmtPrice={formatTimeline}
          reduceMotion={reduceMotion}
        />
      </section>

      {/* How it works */}
      <section className="space-y-3">
        <h2 className="text-base sm:text-lg font-bold">{t("loyalty_how_title")}</h2>
        <ol className="space-y-2">
          {([
            { icon: Sparkles, title: t("loyalty_how_1_title"), body: t("loyalty_how_1_body"), n: "1" },
            { icon: TrendingDown, title: t("loyalty_how_2_title"), body: t("loyalty_how_2_body"), n: "2" },
            {
              icon: Infinity,
              title: t("loyalty_how_3_title"),
              body: withPriceToken(t("loyalty_how_3_body"), "{floor}", fmtPrice(floorPrice)),
              n: "3",
            },
          ] as const).map(({ icon: Icon, title, body, n }) => (
            <li
              key={n}
              className="flex gap-3 rounded-xl border border-border/50 bg-card/40 px-3.5 py-3"
            >
              <div className="relative shrink-0">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                  <Icon className="h-4 w-4" strokeWidth={2} />
                </div>
                <span className="absolute -top-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-background border border-border text-[9px] font-bold text-muted-foreground">
                  {n}
                </span>
              </div>
              <div className="min-w-0 pt-0.5">
                <p className="text-sm font-semibold leading-snug">{title}</p>
                <p className="text-xs sm:text-[13px] text-muted-foreground leading-relaxed mt-0.5">
                  {body}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <aside className="rounded-xl border border-amber-500/20 bg-amber-500/[0.06] px-4 py-3.5 flex gap-3">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-400/20 text-amber-800 dark:text-amber-200">
          <Infinity className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-bold text-amber-950 dark:text-amber-100">
            {t("loyalty_forever_title")}
          </p>
          <p className="mt-0.5 text-xs sm:text-sm text-muted-foreground leading-relaxed">
            {t("loyalty_forever_body")}
          </p>
        </div>
      </aside>

      <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
        <Button asChild className="rounded-xl h-11 font-semibold flex-1 sm:flex-none">
          <Link href={`/${language}`}>{t("loyalty_cta_check")}</Link>
        </Button>
        <Button asChild variant="outline" className="rounded-xl h-11 font-semibold flex-1 sm:flex-none">
          <Link href={`/${language}/pricing`}>{t("loyalty_cta_pricing")}</Link>
        </Button>
      </div>
    </div>
  );
}

/** @deprecated Prefer LoyaltyCompactStrip on reports; kept for any leftover imports. */
export function LoyaltyTimelineCard({
  loyalty,
  fmtPrice,
  className,
}: {
  loyalty: LoyaltySnapshot;
  fmtPrice: FmtPrice;
  className?: string;
}) {
  const { language } = useTranslation();
  return (
    <LoyaltyCompactStrip
      loyalty={loyalty}
      fmtPrice={fmtPrice}
      language={language}
      className={className}
    />
  );
}
