import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import type { LoyaltySnapshot } from "@workspace/api-client-react";
import { motion, useReducedMotion } from "framer-motion";
import { Check, ChevronRight, Infinity, Sparkles, TrendingDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/i18n/context";
import { LoyaltyLevelBadge, loyaltyLevelCode, useLoyaltyLevelLabel } from "@/components/loyalty-level-badge";
import { dashboardPath } from "@/lib/dashboard-nav";
import { Button } from "@/components/ui/button";
import { useLightMotion } from "@/hooks/use-light-motion";

const MAX_UNITS = 5;

/** Units needed to unlock this level from the previous one (L0 is the start). */
function stepNeed(level: number): number {
  if (level <= 0) return 0;
  if (level >= MAX_UNITS) return MAX_UNITS; // cumulative to Max
  return 1;
}

/** How far the user has filled this step’s meter. */
function stepHave(level: number, progress: number): number {
  const p = Math.max(0, Math.floor(progress));
  if (level <= 0) return 0;
  if (level >= MAX_UNITS) return Math.min(MAX_UNITS, p);
  // Levels 1–4: one purchase unlocks that rung
  return p >= level ? 1 : 0;
}

function stepFractionLabel(level: number, progress: number): string | null {
  if (level <= 0) return null;
  const need = stepNeed(level);
  const have = stepHave(level, progress);
  return `${have}/${need}`;
}

/** Compact one-row strip for the reports dashboard — links to the loyalty page. */
export function LoyaltyCompactStrip({
  loyalty,
  fmtPrice,
  language,
  className,
}: {
  loyalty: LoyaltySnapshot;
  fmtPrice: (n: number) => string;
  language: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const savings = Math.max(0, loyalty.catalogSalePrice - loyalty.nextPrice);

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
          {t("loyalty_next_report").replace("{price}", fmtPrice(loyalty.nextPrice))}
        </p>
        <p className="text-[11px] text-muted-foreground truncate">
          {loyalty.atFloor
            ? t("loyalty_floor_locked")
            : savings > 0.009
              ? t("loyalty_saving_vs_start").replace("{amount}", fmtPrice(savings))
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

function TimelineStepRow({
  level,
  price,
  status,
  progress,
  fmtPrice,
  index,
  reduceMotion,
}: {
  level: number;
  price: number;
  status: "done" | "current" | "upcoming";
  progress: number;
  fmtPrice: (n: number) => string;
  index: number;
  reduceMotion: boolean;
}) {
  const { t } = useTranslation();
  const fullLabel = useLoyaltyLevelLabel(level);
  const fraction = stepFractionLabel(level, progress);
  const isCurrent = status === "current";
  const isDone = status === "done";
  const isMax = level >= MAX_UNITS;
  const need = stepNeed(level);
  const have = stepHave(level, progress);
  const fillPct = need > 0 ? Math.round((have / need) * 100) : 100;

  return (
    <motion.li
      initial={reduceMotion ? false : { opacity: 0, x: -12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: reduceMotion ? 0 : 0.06 * index, duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      className="relative flex gap-3 sm:gap-4"
    >
      {/* Rail node */}
      <div className="relative z-[1] flex w-10 sm:w-12 shrink-0 flex-col items-center">
        <motion.div
          className={cn(
            "flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-full border-2 text-[11px] sm:text-xs font-bold tabular-nums",
            isDone && "border-emerald-500 bg-emerald-500 text-white",
            isCurrent && "border-emerald-500 bg-emerald-600 text-white shadow-md shadow-emerald-600/30 ring-4 ring-emerald-500/15",
            status === "upcoming" && "border-border bg-background text-muted-foreground",
            isMax && isDone && "border-amber-400 bg-amber-400 text-amber-950",
            isMax && isCurrent && "border-amber-400 bg-amber-400 text-amber-950 ring-amber-400/20",
          )}
          animate={
            isCurrent && !reduceMotion
              ? { scale: [1, 1.04, 1] }
              : undefined
          }
          transition={
            isCurrent && !reduceMotion
              ? { repeat: Infinity, duration: 2.4, ease: "easeInOut" }
              : undefined
          }
        >
          {isDone ? <Check className="h-4 w-4" strokeWidth={2.5} /> : loyaltyLevelCode(level)}
        </motion.div>
      </div>

      {/* Card */}
      <div
        className={cn(
          "min-w-0 flex-1 rounded-xl border px-3.5 py-3 sm:px-4 sm:py-3.5 transition-colors",
          isCurrent && "border-emerald-500/50 bg-emerald-500/[0.08] shadow-sm shadow-emerald-500/10",
          isDone && "border-emerald-500/20 bg-emerald-500/[0.04]",
          status === "upcoming" && "border-border/60 bg-card/50",
          isMax && (isCurrent || isDone) && "border-amber-500/35 bg-amber-500/[0.07]",
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-bold tracking-tight truncate">{fullLabel}</p>
            <p className="text-lg sm:text-xl font-black tabular-nums tracking-tight leading-none mt-1">
              {fmtPrice(price)}
              <span className="ml-1.5 text-[11px] font-medium text-muted-foreground">{t("per_report")}</span>
            </p>
          </div>
          <div className="shrink-0 text-right">
            {isCurrent && (
              <span className="inline-flex rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                {t("loyalty_you_are_here")}
              </span>
            )}
            {isDone && !isCurrent && (
              <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                {t("loyalty_step_unlocked")}
              </span>
            )}
            {status === "upcoming" && fraction && (
              <span className="text-[10px] font-semibold tabular-nums text-muted-foreground">
                {fraction}
              </span>
            )}
          </div>
        </div>

        {/* Fraction meter — how to unlock this rung */}
        {level > 0 && (
          <div className="mt-2.5 space-y-1">
            <div className="flex items-center justify-between gap-2 text-[10px] sm:text-[11px]">
              <span className="text-muted-foreground">
                {isMax
                  ? t("loyalty_step_to_max")
                  : isDone
                    ? t("loyalty_step_unlocked")
                    : t("loyalty_step_to_unlock")}
              </span>
              <span
                className={cn(
                  "font-bold tabular-nums",
                  isDone || have >= need
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-foreground",
                )}
              >
                {fraction}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-muted/80 overflow-hidden">
              <motion.div
                className={cn(
                  "h-full rounded-full",
                  isMax ? "bg-amber-400" : "bg-emerald-500",
                )}
                initial={reduceMotion ? false : { width: 0 }}
                animate={{ width: `${fillPct}%` }}
                transition={{ delay: reduceMotion ? 0 : 0.15 + index * 0.05, duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
          </div>
        )}
        {level === 0 && (
          <p className="mt-2 text-[11px] text-muted-foreground leading-snug">
            {t("loyalty_step_start_hint")}
          </p>
        )}
      </div>
    </motion.li>
  );
}

function TimelineRail({
  progress,
  reduceMotion,
  stepCount,
}: {
  progress: number;
  reduceMotion: boolean;
  stepCount: number;
}) {
  // Fill height: progress / 5 of the rail between first and last node centers
  const fillPct = Math.min(100, (Math.min(progress, MAX_UNITS) / MAX_UNITS) * 100);

  return (
    <div
      className="pointer-events-none absolute left-0 top-5 bottom-5 w-10 sm:w-12 flex justify-center"
      aria-hidden
    >
      <div className="relative w-0.5 rounded-full bg-border/70 overflow-hidden self-stretch">
        <motion.div
          className="absolute inset-x-0 top-0 origin-top rounded-full bg-gradient-to-b from-emerald-400 via-emerald-500 to-amber-400"
          initial={reduceMotion ? false : { height: 0 }}
          animate={{ height: `${fillPct}%` }}
          transition={{ duration: reduceMotion ? 0 : 0.8, ease: [0.22, 1, 0.36, 1], delay: 0.2 }}
        />
      </div>
      {/* Soft pulse on the next rung tip */}
      {!reduceMotion && progress < MAX_UNITS && (
        <motion.span
          className="absolute left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-emerald-400 shadow shadow-emerald-400/40"
          style={{ top: `calc(${fillPct}% - 4px)` }}
          animate={{ opacity: [0.35, 1, 0.35], scale: [0.85, 1.15, 0.85] }}
          transition={{ repeat: Infinity, duration: 1.8, ease: "easeInOut" }}
        />
      )}
      <span className="sr-only">{stepCount} steps</span>
    </div>
  );
}

/** Animated demo: one climb 0→5 for newcomers, then settles on real progress. */
function useDemoProgress(realProgress: number, enabled: boolean, reduceMotion: boolean) {
  const [demo, setDemo] = useState(realProgress);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!enabled || reduceMotion || realProgress > 0) {
      setDemo(realProgress);
      setPlaying(false);
      return;
    }

    let step = 0;
    setDemo(0);
    setPlaying(true);
    const id = window.setInterval(() => {
      step += 1;
      if (step > MAX_UNITS) {
        window.clearInterval(id);
        setDemo(realProgress);
        setPlaying(false);
        return;
      }
      setDemo(step);
    }, 850);
    return () => window.clearInterval(id);
  }, [realProgress, enabled, reduceMotion]);

  return { progress: demo, playing };
}

/** Full loyalty explanation page content. */
export function LoyaltyPageContent({
  loyalty,
  fmtPrice,
  language,
}: {
  loyalty: LoyaltySnapshot;
  fmtPrice: (n: number) => string;
  language: string;
}) {
  const { t } = useTranslation();
  const light = useLightMotion();
  const prefersReduced = useReducedMotion();
  const reduceMotion = Boolean(light || prefersReduced);
  const savings = Math.max(0, loyalty.catalogSalePrice - loyalty.nextPrice);
  const floorPrice = loyalty.timeline[loyalty.timeline.length - 1]?.price ?? loyalty.nextPrice;
  const unitsToMax = MAX_UNITS;
  const unitsHave = Math.min(loyalty.progress, unitsToMax);

  // Visual demo: one climb at L0 so newcomers see how levels rise
  const { progress: demoProgress, playing: showingDemo } = useDemoProgress(
    loyalty.progress,
    true,
    reduceMotion,
  );
  const displayProgress = showingDemo ? demoProgress : loyalty.progress;
  const displayTimeline = useMemo(() => {
    // Rebuild statuses from displayProgress for the demo animation
    const currentIdx = Math.min(displayProgress, MAX_UNITS);
    return loyalty.timeline.map((step) => {
      let status: "done" | "current" | "upcoming";
      if (step.level < currentIdx) status = "done";
      else if (step.level === currentIdx) status = "current";
      else status = "upcoming";
      return { ...step, status };
    });
  }, [loyalty.timeline, displayProgress]);

  return (
    <div className="space-y-6">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-2xl border border-emerald-500/20 bg-gradient-to-br from-emerald-500/[0.12] via-background to-background">
        <div
          className="pointer-events-none absolute -right-8 -top-10 h-36 w-36 rounded-full bg-emerald-400/10 blur-2xl"
          aria-hidden
        />
        <div className="relative p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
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
              <span className="text-[11px] font-semibold tabular-nums text-muted-foreground">
                {t("loyalty_overall_progress")
                  .replace("{have}", String(unitsHave))
                  .replace("{need}", String(unitsToMax))}
              </span>
            )}
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
              {t("loyalty_next_label")}
            </p>
            <p className="text-3xl sm:text-4xl font-black tracking-tight tabular-nums leading-none">
              {fmtPrice(loyalty.nextPrice)}
              <span className="ml-2 text-sm font-medium text-muted-foreground">{t("per_report")}</span>
            </p>
            {savings > 0.009 && (
              <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-400 font-medium">
                {t("loyalty_saving_vs_start").replace("{amount}", fmtPrice(savings))}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="h-2 rounded-full bg-muted/80 overflow-hidden">
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-emerald-400"
                initial={reduceMotion ? false : { width: 0 }}
                animate={{ width: `${(unitsHave / unitsToMax) * 100}%` }}
                transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
            <p className="text-[11px] text-muted-foreground">
              {loyalty.atFloor
                ? t("loyalty_floor_locked")
                : t("loyalty_overall_hint").replace("{left}", String(Math.max(0, unitsToMax - unitsHave)))}
            </p>
          </div>
        </div>
      </section>

      {/* Animated path */}
      <section className="space-y-3">
        <div className="flex items-end justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-bold">{t("loyalty_path_title")}</h2>
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
              {t("loyalty_path_subtitle")}
            </p>
          </div>
          {showingDemo && (
            <span className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400 animate-pulse">
              {t("loyalty_demo_label")}
            </span>
          )}
        </div>

        <div className="relative pl-0">
          <TimelineRail
            progress={displayProgress}
            reduceMotion={reduceMotion}
            stepCount={displayTimeline.length}
          />
          <ol className="relative space-y-3 sm:space-y-3.5">
            {displayTimeline.map((step, index) => (
              <TimelineStepRow
                key={step.level}
                level={step.level}
                price={step.price}
                status={step.status}
                progress={displayProgress}
                fmtPrice={fmtPrice}
                index={index}
                reduceMotion={reduceMotion}
              />
            ))}
          </ol>
        </div>
      </section>

      {/* How it works */}
      <section className="space-y-3">
        <h2 className="text-base sm:text-lg font-bold">{t("loyalty_how_title")}</h2>
        <ol className="space-y-2">
          {[
            { icon: Sparkles, title: t("loyalty_how_1_title"), body: t("loyalty_how_1_body"), n: "1" },
            { icon: TrendingDown, title: t("loyalty_how_2_title"), body: t("loyalty_how_2_body"), n: "2" },
            {
              icon: Infinity,
              title: t("loyalty_how_3_title"),
              body: t("loyalty_how_3_body").replace("{floor}", fmtPrice(floorPrice)),
              n: "3",
            },
          ].map(({ icon: Icon, title, body, n }, i) => (
            <motion.li
              key={n}
              initial={reduceMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: reduceMotion ? 0 : 0.05 * i, duration: 0.3 }}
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
            </motion.li>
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
  fmtPrice: (n: number) => string;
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
