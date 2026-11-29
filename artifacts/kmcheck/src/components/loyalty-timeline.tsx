import type { LoyaltySnapshot } from "@workspace/api-client-react";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/i18n/context";
import { LoyaltyLevelBadge } from "@/components/loyalty-level-badge";

export function LoyaltyTimelineCard({
  loyalty,
  fmtPrice,
  className,
}: {
  loyalty: LoyaltySnapshot;
  fmtPrice: (n: number) => string;
  className?: string;
}) {
  const { t } = useTranslation();
  const savings = Math.max(0, loyalty.catalogSalePrice - loyalty.nextPrice);

  return (
    <div
      className={cn(
        "rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-emerald-500/10 via-background to-background p-4 sm:p-5 shadow-sm",
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <LoyaltyLevelBadge
              level={loyalty.level}
              label={loyalty.levelLabel}
              className={cn(
                loyalty.level >= 6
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
          <p className="text-sm sm:text-base font-semibold tracking-tight">
            {t("loyalty_next_report")
              .replace("{price}", fmtPrice(loyalty.nextPrice))}
          </p>
          {savings > 0.009 && (
            <p className="text-xs text-muted-foreground">
              {t("loyalty_saving_vs_start")
                .replace("{amount}", fmtPrice(savings))}
            </p>
          )}
        </div>
      </div>

      <ol className="grid grid-cols-6 gap-1.5 sm:gap-2">
        {loyalty.timeline.map((step) => {
          const isCurrent = step.status === "current";
          const isDone = step.status === "done";
          return (
            <li
              key={step.level}
              className={cn(
                "relative rounded-xl border px-1 py-2 sm:px-2 sm:py-2.5 text-center transition-colors",
                isCurrent && "border-emerald-500 bg-emerald-500/15 shadow-sm ring-1 ring-emerald-500/30",
                isDone && "border-emerald-500/30 bg-emerald-500/5 opacity-80",
                step.status === "upcoming" && "border-border/70 bg-muted/30",
              )}
            >
              <p className={cn(
                "text-[9px] sm:text-[10px] font-bold uppercase tracking-wider mb-0.5",
                isCurrent ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground",
              )}>
                L{step.level}
              </p>
              <p className={cn(
                "text-[11px] sm:text-xs font-bold tabular-nums",
                isCurrent ? "text-foreground" : "text-muted-foreground",
              )}>
                {fmtPrice(step.price)}
              </p>
              {isCurrent && (
                <span className="mt-1 block text-[9px] font-semibold text-emerald-700 dark:text-emerald-400">
                  {t("loyalty_you_are_here")}
                </span>
              )}
            </li>
          );
        })}
      </ol>

      {!loyalty.atFloor && (
        <p className="mt-3 text-[11px] sm:text-xs text-muted-foreground leading-relaxed">
          {t("loyalty_timeline_hint")
            .replace("{floor}", fmtPrice(loyalty.timeline[loyalty.timeline.length - 1]?.price ?? loyalty.nextPrice))}
        </p>
      )}
    </div>
  );
}
