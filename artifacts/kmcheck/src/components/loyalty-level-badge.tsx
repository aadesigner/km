import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export function LoyaltyLevelBadge({
  level,
  label,
  className,
  tooltip,
}: {
  level: number;
  label?: string;
  className?: string;
  /** Optional hover/focus explanation (e.g. pricing page). */
  tooltip?: string;
}) {
  const text = label ?? (level >= 5 ? `Level ${level} · Max` : `Level ${level}`);
  const badge = (
    <Badge
      className={cn(
        "rounded-full border-0 px-2.5 py-0.5 text-[10px] font-bold tracking-wide",
        level >= 5
          ? "bg-amber-400 text-amber-950"
          : "bg-white/20 text-white backdrop-blur-sm",
        tooltip && "cursor-help",
        className,
      )}
    >
      {text}
    </Badge>
  );

  if (!tooltip) return badge;

  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" className="inline-flex outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-full">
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
