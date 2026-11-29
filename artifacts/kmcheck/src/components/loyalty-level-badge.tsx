import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function LoyaltyLevelBadge({
  level,
  label,
  className,
}: {
  level: number;
  label?: string;
  className?: string;
}) {
  const text = label ?? (level >= 6 ? `Level ${level} · Max` : `Level ${level}`);
  return (
    <Badge
      className={cn(
        "rounded-full border-0 px-2.5 py-0.5 text-[10px] font-bold tracking-wide",
        level >= 6
          ? "bg-amber-400 text-amber-950"
          : "bg-white/20 text-white backdrop-blur-sm",
        className,
      )}
    >
      {text}
    </Badge>
  );
}
