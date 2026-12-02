import type { ReactNode } from "react";
import { Link } from "wouter";
import type { LoyaltySnapshot } from "@workspace/api-client-react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Check, ChevronRight, Infinity, Sparkles, TrendingDown } from "lucide-react";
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
      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: reduceMotion ? 0 : 0.05 * index, duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      className="relative z-[1] flex flex-1 min-w-0 flex-col items-center text-center"
      title={fullLabel}
    >
      <motion.span
        className={cn(
          "flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-full border text-[10px] sm:text-[11px] font-bold tabular-nums transition-shadow",
          isDone && "border-emerald-500/80 bg-emerald-500 text-white shadow-sm shadow-emerald-600/20",
          isCurrent && !isMax && "border-emerald-400 bg-emerald-600 text-white shadow-lg shadow-emerald-600/30 ring-[5px] ring-emerald-500/12",
          isCurrent && isMax && "border-amber-300 bg-amber-400 text-amber-950 shadow-lg shadow-amber-500/25 ring-[5px] ring-amber-400/15",
          status === "upcoming" && "border-border/80 bg-background/80 text-muted-foreground backdrop-blur-sm",
          isDone && isMax && "border-amber-400/90 bg-amber-400 text-amber-950",
        )}
        aria-label={fullLabel}
      >
        {isDone ? <Check className="h-3.5 w-3.5 sm:h-4 sm:w-4" strokeWidth={2.5} /> : code}
      </motion.span>

      <p
        className={cn(
          "mt-3 text-sm sm:text-base font-bold leading-none tracking-tight",
          isCurrent ? "text-foreground" : "text-muted-foreground/80",
        )}
      >
        {fmtPrice(price)}
      </p>

      <p className="mt-1.5 hidden sm:block text-[10px] font-medium uppercase tracking-[0.08em] text-muted-foreground/70 truncate max-w-full px-0.5">
        {fullLabel}
      </p>

      {isCurrent ? (
        <span className="mt-2 inline-flex rounded-md bg-emerald-600/90 px-1.5 py-0.5 text-[8px] sm:text-[9px] font-semibold text-white leading-none tracking-wide">
          {currentLabel}
        </span>
      ) : (
        <span className="mt-2 h-[14px]" aria-hidden />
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
  const fillPct = (have / PURCHASES_TO_MAX) * 100;

  return (
    <div className="relative overflow-hidden rounded-2xl border border-border/50 bg-gradient-to-b from-card/80 to-card/30 px-2.5 py-5 sm:px-5 sm:py-6 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)]">
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_20%_0%,rgba(16,185,129,0.07),transparent_55%),radial-gradient(ellipse_at_90%_100%,rgba(245,158,11,0.05),transparent_50%)]"
        aria-hidden
      />
      <div className="relative">
        <div
          className="pointer-events-none absolute left-[8%] right-[8%] top-[20px] sm:top-[22px] h-[3px] rounded-full bg-border/50"
          aria-hidden
        >
          <motion.div
            className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-emerald-500 to-amber-400"
            initial={reduceMotion ? false : { width: 0 }}
            animate={{ width: `${fillPct}%` }}
            transition={{ duration: reduceMotion ? 0 : 0.8, ease: [0.22, 1, 0.36, 1] }}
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
  const progressPct = (have / PURCHASES_TO_MAX) * 100;
  const isFirstReport = loyalty.progress <= 0;
  const formatDiscount = fmtDiscount ?? fmtPrice;
  const formatTimeline = fmtTimeline ?? fmtPrice;
  const atMax = loyalty.level >= 5 || loyalty.atFloor;

  const fadeUp = (delay: number) =>
    reduceMotion
      ? undefined
      : {
          initial: { opacity: 0, y: 12 },
          animate: { opacity: 1, y: 0 },
          transition: { delay, duration: 0.45, ease: [0.22, 1, 0.36, 1] as const },
        };

  return (
    <div className="relative space-y-8 sm:space-y-10">
      {/* Ambient page wash */}
      <div
        className="pointer-events-none absolute -inset-x-4 -top-2 h-[28rem] -z-10 rounded-[2rem] bg-[radial-gradient(ellipse_at_top,rgba(16,185,129,0.09),transparent_58%),radial-gradient(ellipse_at_80%_20%,rgba(245,158,11,0.05),transparent_45%)] dark:bg-[radial-gradient(ellipse_at_top,rgba(16,185,129,0.12),transparent_55%),radial-gradient(ellipse_at_85%_15%,rgba(245,158,11,0.06),transparent_40%)]"
        aria-hidden
      />

      {/* Main membership card */}
      <motion.section
        {...fadeUp(0)}
        className={cn(
          "relative overflow-hidden rounded-[1.5rem] sm:rounded-[1.75rem]",
          "border border-white/10",
          atMax
            ? "bg-gradient-to-br from-stone-900 via-stone-900 to-amber-950"
            : "bg-gradient-to-br from-emerald-950 via-emerald-950 to-emerald-900",
          "px-5 py-7 sm:px-8 sm:py-9 text-white shadow-xl shadow-emerald-950/20 dark:shadow-black/40",
        )}
      >
        {/* Atmosphere */}
        <div
          className={cn(
            "pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full blur-3xl",
            atMax ? "bg-amber-400/20" : "bg-emerald-400/25",
          )}
          aria-hidden
        />
        <div
          className="pointer-events-none absolute -bottom-28 left-0 h-56 w-56 rounded-full bg-teal-400/10 blur-3xl"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(135deg,rgba(255,255,255,0.07)_0%,transparent_42%,transparent_58%,rgba(255,255,255,0.03)_100%)]"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white/35 to-transparent"
          aria-hidden
        />

        <div className="relative flex flex-wrap items-start justify-between gap-3 mb-8">
          <LoyaltyLevelBadge
            level={loyalty.level}
            className={cn(
              "shadow-md ring-1 ring-white/15",
              atMax
                ? "bg-amber-400 text-amber-950"
                : "bg-white/15 text-white backdrop-blur-md",
            )}
          />
          {loyalty.atFloor ? (
            <span className="inline-flex items-center gap-1.5 rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-emerald-100 ring-1 ring-white/10 backdrop-blur-sm">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-300 animate-pulse" aria-hidden />
              {t("loyalty_floor_locked")}
            </span>
          ) : (
            <span className="text-[11px] font-medium tabular-nums tracking-wide text-white/55">
              {t("loyalty_overall_progress")
                .replace("{have}", String(have))
                .replace("{need}", String(PURCHASES_TO_MAX))}
            </span>
          )}
        </div>

        <p className="relative text-[11px] sm:text-xs font-semibold uppercase tracking-[0.16em] text-white/50 mb-3">
          {t(isFirstReport ? "loyalty_first_label" : "loyalty_next_label")}
        </p>

        <div className="relative flex flex-wrap items-end gap-x-3 gap-y-2">
          <p className="text-[3rem] sm:text-[3.5rem] md:text-[3.85rem] font-black tracking-[-0.04em] leading-none text-white">
            {fmtPrice(loyalty.nextPrice)}
          </p>
          <div className="mb-2 flex flex-col gap-0.5">
            <span className="text-sm font-medium text-white/55">
              {t("per_report")}
            </span>
            {loyalty.catalogSalePrice > loyalty.nextPrice + 0.009 && (
              <span className="text-xs tabular-nums text-white/35 line-through decoration-white/30">
                {fmtPrice(loyalty.catalogSalePrice)}
              </span>
            )}
          </div>
        </div>

        {savings > 0.009 && (
          <div className="relative mt-5 inline-flex items-center gap-2 rounded-lg bg-white/10 px-3 py-1.5 text-sm font-medium text-emerald-100 ring-1 ring-white/10 backdrop-blur-sm">
            <TrendingDown className="h-3.5 w-3.5 shrink-0 text-emerald-300" aria-hidden />
            {withPriceToken(t("loyalty_saving_vs_start"), "{amount}", formatDiscount(savings))}
          </div>
        )}

        {/* Progress on dark card */}
        <div className="relative mt-8 sm:mt-9">
          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden ring-1 ring-inset ring-white/5">
            <motion.div
              className={cn(
                "h-full rounded-full",
                atMax
                  ? "bg-gradient-to-r from-amber-300 to-amber-200"
                  : "bg-gradient-to-r from-emerald-300 via-emerald-200 to-teal-200",
              )}
              initial={reduceMotion ? false : { width: 0 }}
              animate={{ width: `${progressPct}%` }}
              transition={{ duration: reduceMotion ? 0 : 0.85, delay: reduceMotion ? 0 : 0.12, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>
          {!loyalty.atFloor && (
            <p className="mt-3 text-[11px] text-white/45 leading-snug">
              {t("loyalty_overall_hint").replace("{left}", String(Math.max(0, PURCHASES_TO_MAX - have)))}
            </p>
          )}
        </div>
      </motion.section>

      {/* Path */}
      <motion.section {...fadeUp(0.08)} className="space-y-4">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-bold tracking-tight">{t("loyalty_path_title")}</h2>
            <p className="text-xs sm:text-sm text-muted-foreground mt-1 max-w-md leading-relaxed">
              {t("loyalty_path_subtitle")}
            </p>
          </div>
        </div>

        <HorizontalLoyaltyPath
          timeline={loyalty.timeline}
          progress={loyalty.progress}
          fmtPrice={formatTimeline}
          reduceMotion={reduceMotion}
        />
      </motion.section>

      {/* How it works */}
      <motion.section {...fadeUp(0.14)} className="space-y-4">
        <h2 className="text-lg sm:text-xl font-bold tracking-tight">{t("loyalty_how_title")}</h2>
        <ol className="relative space-y-0">
          <div
            className="pointer-events-none absolute left-[17px] sm:left-[19px] top-3 bottom-3 w-px bg-gradient-to-b from-emerald-500/40 via-border to-amber-400/30"
            aria-hidden
          />
          {([
            { icon: Sparkles, title: t("loyalty_how_1_title"), body: t("loyalty_how_1_body"), n: "1" },
            { icon: TrendingDown, title: t("loyalty_how_2_title"), body: t("loyalty_how_2_body"), n: "2" },
            {
              icon: Infinity,
              title: t("loyalty_how_3_title"),
              body: withPriceToken(t("loyalty_how_3_body"), "{floor}", fmtPrice(floorPrice)),
              n: "3",
            },
          ] as const).map(({ icon: Icon, title, body, n }, i) => (
            <motion.li
              key={n}
              initial={reduceMotion ? false : { opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: reduceMotion ? 0 : 0.18 + i * 0.06, duration: 0.35 }}
              className="relative flex gap-3.5 sm:gap-4 py-3.5 first:pt-0 last:pb-0"
            >
              <div className="relative z-[1] flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full border border-emerald-500/20 bg-background text-emerald-700 dark:text-emerald-400 shadow-sm">
                <Icon className="h-4 w-4" strokeWidth={2} />
              </div>
              <div className="min-w-0 pt-1.5 pb-1">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/70 mb-1">
                  {n.padStart(2, "0")}
                </p>
                <p className="text-sm sm:text-[15px] font-semibold leading-snug tracking-tight">{title}</p>
                <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed mt-1 max-w-prose">
                  {body}
                </p>
              </div>
            </motion.li>
          ))}
        </ol>
      </motion.section>

      {/* Forever note */}
      <motion.aside
        {...fadeUp(0.2)}
        className="relative overflow-hidden rounded-2xl border border-amber-500/15 bg-gradient-to-r from-amber-500/[0.07] via-transparent to-emerald-500/[0.05] px-5 py-4 sm:px-6 sm:py-5"
      >
        <div className="flex gap-3.5 sm:gap-4">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-400/15 text-amber-800 dark:text-amber-200 ring-1 ring-amber-400/20">
            <Infinity className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold tracking-tight text-foreground">
              {t("loyalty_forever_title")}
            </p>
            <p className="mt-1 text-xs sm:text-sm text-muted-foreground leading-relaxed max-w-prose">
              {t("loyalty_forever_body")}
            </p>
          </div>
        </div>
      </motion.aside>

      <motion.div {...fadeUp(0.24)} className="flex flex-col sm:flex-row gap-2.5 pt-1">
        <Button asChild className="rounded-xl h-11 font-semibold flex-1 sm:flex-none sm:min-w-[10.5rem] group">
          <Link href={`/${language}`}>
            {t("loyalty_cta_check")}
            <ArrowRight className="ml-1.5 h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </Button>
        <Button asChild variant="outline" className="rounded-xl h-11 font-semibold flex-1 sm:flex-none border-border/70 bg-background/50 backdrop-blur-sm">
          <Link href={`/${language}/pricing`}>{t("loyalty_cta_pricing")}</Link>
        </Button>
      </motion.div>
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
