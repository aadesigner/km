import { Link } from "wouter";
import type { LoyaltySnapshot } from "@workspace/api-client-react";
import { ChevronRight, Infinity, Sparkles, TrendingDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/i18n/context";
import { LoyaltyLevelBadge } from "@/components/loyalty-level-badge";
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
        label={loyalty.levelLabel}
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

function LadderSteps({
  loyalty,
  fmtPrice,
}: {
  loyalty: LoyaltySnapshot;
  fmtPrice: (n: number) => string;
}) {
  const { t } = useTranslation();
  return (
    <ol className="grid grid-cols-6 gap-1 sm:gap-1.5">
      {loyalty.timeline.map((step) => {
        const isCurrent = step.status === "current";
        const isDone = step.status === "done";
        return (
          <li
            key={step.level}
            className={cn(
              "rounded-lg border px-1 py-1.5 sm:py-2 text-center",
              isCurrent && "border-emerald-500 bg-emerald-500/15 ring-1 ring-emerald-500/25",
              isDone && "border-emerald-500/25 bg-emerald-500/5",
              step.status === "upcoming" && "border-border/60 bg-muted/25",
            )}
          >
            <p className={cn(
              "text-[9px] font-bold uppercase tracking-wider",
              isCurrent ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground",
            )}>
              L{step.level}
            </p>
            <p className={cn(
              "text-[10px] sm:text-[11px] font-bold tabular-nums mt-0.5",
              isCurrent ? "text-foreground" : "text-muted-foreground",
            )}>
              {fmtPrice(step.price)}
            </p>
            {isCurrent && (
              <span className="mt-0.5 block text-[8px] sm:text-[9px] font-semibold text-emerald-700 dark:text-emerald-400">
                {t("loyalty_you_are_here")}
              </span>
            )}
          </li>
        );
      })}
    </ol>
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

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="rounded-2xl border border-emerald-500/20 bg-gradient-to-br from-emerald-500/10 via-background to-background p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2.5 mb-3">
          <LoyaltyLevelBadge
            level={loyalty.level}
            label={loyalty.levelLabel}
            className={cn(
              loyalty.level >= 5
                ? "bg-amber-400 text-amber-950"
                : "bg-emerald-600 text-white",
            )}
          />
          {loyalty.atFloor && (
            <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
              {t("loyalty_floor_locked")}
            </span>
          )}
        </div>
        <p className="text-xl sm:text-2xl font-bold tracking-tight tabular-nums">
          {fmtPrice(loyalty.nextPrice)}
          <span className="ml-1.5 text-sm font-medium text-muted-foreground">{t("per_report")}</span>
        </p>
        {savings > 0.009 && (
          <p className="mt-1 text-sm text-muted-foreground">
            {t("loyalty_saving_vs_start").replace("{amount}", fmtPrice(savings))}
          </p>
        )}
        <div className="mt-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">
            {t("loyalty_progress_label")}
          </p>
          <LadderSteps loyalty={loyalty} fmtPrice={fmtPrice} />
        </div>
      </div>

      <div>
        <h2 className="text-base sm:text-lg font-bold mb-3">{t("loyalty_how_title")}</h2>
        <div className="space-y-2.5">
          {[
            { icon: Sparkles, title: t("loyalty_how_1_title"), body: t("loyalty_how_1_body") },
            { icon: TrendingDown, title: t("loyalty_how_2_title"), body: t("loyalty_how_2_body") },
            { icon: Infinity, title: t("loyalty_how_3_title"), body: t("loyalty_how_3_body").replace("{floor}", fmtPrice(floorPrice)) },
          ].map(({ icon: Icon, title, body }) => (
            <div
              key={title}
              className="flex gap-3 rounded-xl border border-border/60 bg-background px-3.5 py-3"
            >
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold">{title}</p>
                <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed mt-0.5">{body}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.07] px-3.5 py-3.5">
        <p className="text-sm font-bold text-amber-900 dark:text-amber-200">{t("loyalty_forever_title")}</p>
        <p className="mt-1 text-xs sm:text-sm text-muted-foreground leading-relaxed">
          {t("loyalty_forever_body")}
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-2.5">
        <Button asChild className="rounded-xl h-11 font-semibold">
          <Link href={`/${language}`}>{t("loyalty_cta_check")}</Link>
        </Button>
        <Button asChild variant="outline" className="rounded-xl h-11 font-semibold">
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
