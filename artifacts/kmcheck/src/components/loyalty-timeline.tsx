import { Link } from "wouter";
import type { LoyaltySnapshot } from "@workspace/api-client-react";
import { ChevronRight, Infinity, Sparkles, TrendingDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/i18n/context";
import { LoyaltyLevelBadge, LoyaltyStepChip } from "@/components/loyalty-level-badge";
import { dashboardPath } from "@/lib/dashboard-nav";
import { Button } from "@/components/ui/button";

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
  const savings = Math.max(0, loyalty.catalogSalePrice - loyalty.nextPrice);
  const floorPrice = loyalty.timeline[loyalty.timeline.length - 1]?.price ?? loyalty.nextPrice;
  const stepsDone = loyalty.timeline.filter((s) => s.status === "done").length;
  const progressPct = Math.round((Math.min(loyalty.progress, 5) / 5) * 100);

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
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {stepsDone}/5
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

          {/* Slim progress bar */}
          <div className="space-y-1.5">
            <div className="h-1.5 rounded-full bg-muted/80 overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-500 transition-[width] duration-500 ease-out"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Ladder */}
      <section className="space-y-2.5">
        <h2 className="text-sm font-semibold text-muted-foreground">
          {t("loyalty_progress_label")}
        </h2>
        <ol className="grid grid-cols-6 gap-1.5 sm:gap-2">
          {loyalty.timeline.map((step) => (
            <LoyaltyStepChip
              key={step.level}
              level={step.level}
              price={step.price}
              status={step.status}
              fmtPrice={fmtPrice}
              currentLabel={t("loyalty_you_are_here")}
            />
          ))}
        </ol>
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
          ].map(({ icon: Icon, title, body, n }) => (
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

      {/* Forever */}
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
