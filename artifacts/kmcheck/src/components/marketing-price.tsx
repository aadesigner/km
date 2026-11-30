import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Inline price — default splits cents smaller/faded; `uniform` keeps one size/opacity. */
export function PriceAmount({
  amount,
  currencySymbol,
  className,
  wholeClassName,
  centsClassName,
  uniform = false,
  decimalSeparator = ".",
  trimZeroCents = false,
}: {
  amount: number;
  currencySymbol: string;
  className?: string;
  wholeClassName?: string;
  centsClassName?: string;
  /** Same size + full opacity for whole and cents (e.g. 14,99). */
  uniform?: boolean;
  decimalSeparator?: "." | ",";
  /** Hide `.00` / `,00` when the amount is a whole number (e.g. discount €1). */
  trimZeroCents?: boolean;
}) {
  const [whole, fraction] = amount.toFixed(2).split(".");
  const hideCents = trimZeroCents && fraction === "00";

  return (
    <span className={cn("inline-flex items-baseline tabular-nums tracking-tight", className)}>
      <span className={wholeClassName}>
        {currencySymbol}
        {whole}
      </span>
      {!hideCents && (
        <span
          className={cn(
            !uniform && "text-[0.55em] font-bold",
            centsClassName ?? (!uniform ? "text-current/70" : undefined),
          )}
        >
          {decimalSeparator}
          {fraction}
        </span>
      )}
    </span>
  );
}

type MarketingPriceProps = {
  amount: number;
  currencySymbol: string;
  loading?: boolean;
  compareAmount?: number | null;
  /** md = compact cards; lg = pricing hero */
  size?: "md" | "lg";
  align?: "center" | "start";
  className?: string;
};

/** Customer-facing price — symbol smaller than amount, avoids oversized single-line labels. */
export function MarketingPrice({
  amount,
  currencySymbol,
  loading,
  compareAmount,
  size = "lg",
  align = "center",
  className,
}: MarketingPriceProps) {
  const [whole, fraction] = amount.toFixed(2).split(".");

  return (
    <div
      className={cn(
        "flex flex-col gap-1",
        align === "center" ? "items-center" : "items-start",
        className,
      )}
    >
      {compareAmount != null && compareAmount > amount && (
        <span className="text-base sm:text-lg font-medium text-muted-foreground/55 line-through tabular-nums">
          {currencySymbol}
          {compareAmount.toFixed(2)}
        </span>
      )}
      {loading ? (
        <Skeleton className={cn(size === "lg" ? "h-14 w-32" : "h-8 w-20", "rounded-md")} />
      ) : (
        <div
          className={cn(
            "inline-flex items-baseline tabular-nums leading-none",
            align === "center" ? "justify-center" : "justify-start",
          )}
        >
          <span
            className={cn(
              "font-semibold text-primary/80 pr-0.5",
              size === "lg" ? "text-2xl sm:text-3xl" : "text-base sm:text-lg",
            )}
          >
            {currencySymbol}
          </span>
          <span
            className={cn(
              "font-extrabold text-primary tracking-tight",
              size === "lg" ? "text-[2.75rem] sm:text-[3.25rem] md:text-[3.5rem]" : "text-2xl sm:text-[1.65rem]",
            )}
          >
            {whole}
            <span className="text-[0.55em] font-bold text-primary/90">.{fraction}</span>
          </span>
        </div>
      )}
    </div>
  );
}
