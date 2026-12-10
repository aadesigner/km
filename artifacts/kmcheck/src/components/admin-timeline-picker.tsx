import { useEffect, useMemo, useState, type FormEvent } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  type DashboardPeriod,
  PERIOD_LABELS,
} from "@/lib/admin-dashboard-stats";

export type TimelineSelection =
  | { mode: "preset"; period: DashboardPeriod }
  | { mode: "custom"; from: string; to: string };

const PRESETS: DashboardPeriod[] = [
  "today",
  "yesterday",
  "d7",
  "d30",
  "quarter",
  "d180",
  "week",
  "month",
  "lastMonth",
  "year",
];

function utcTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addUtcDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysInclusive(from: string, to: string): number {
  const a = new Date(`${from}T12:00:00.000Z`).getTime();
  const b = new Date(`${to}T12:00:00.000Z`).getTime();
  return Math.max(1, Math.round((b - a) / 86_400_000) + 1);
}

function formatDay(iso: string): string {
  const d = new Date(`${iso}T12:00:00.000Z`);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** Resolve selection into an inclusive from/to window for labels + API. */
export function resolveTimelineWindow(
  selection: TimelineSelection,
  now = new Date(),
): { from: string; to: string; label: string } {
  if (selection.mode === "custom") {
    const from = selection.from;
    const to = selection.to;
    return {
      from,
      to,
      label: `${formatDay(from)} – ${formatDay(to)} · ${daysInclusive(from, to)}d`,
    };
  }

  const today = now.toISOString().slice(0, 10);
  const rolling = (n: number) => addUtcDays(today, -(n - 1));
  const yesterday = addUtcDays(today, -1);
  const monthStart = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
  const lastMonthStart = (() => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    return d.toISOString().slice(0, 10);
  })();
  const weekStart = (() => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const day = d.getUTCDay();
    const diff = day === 0 ? 6 : day - 1;
    d.setUTCDate(d.getUTCDate() - diff);
    return d.toISOString().slice(0, 10);
  })();
  const yearStart = `${now.getUTCFullYear()}-01-01`;

  const map: Record<DashboardPeriod, { from: string; to: string }> = {
    today: { from: today, to: today },
    yesterday: { from: yesterday, to: yesterday },
    d7: { from: rolling(7), to: today },
    d14: { from: rolling(14), to: today },
    d30: { from: rolling(30), to: today },
    d60: { from: rolling(60), to: today },
    week: { from: weekStart, to: today },
    month: { from: monthStart, to: today },
    lastMonth: { from: lastMonthStart, to: addUtcDays(monthStart, -1) },
    quarter: { from: rolling(90), to: today },
    d180: { from: rolling(180), to: today },
    year: { from: yearStart, to: today },
  };

  const w = map[selection.period];
  return {
    from: w.from,
    to: w.to,
    label: `${PERIOD_LABELS[selection.period]} · ${formatDay(w.from)} – ${formatDay(w.to)}`,
  };
}

function triggerLabel(selection: TimelineSelection, windowLabel: string): string {
  if (selection.mode === "preset") return PERIOD_LABELS[selection.period];
  return windowLabel;
}

type Props = {
  value: TimelineSelection;
  onChange: (next: TimelineSelection) => void;
  allowCustom?: boolean;
  className?: string;
};

export function AdminTimelinePicker({
  value,
  onChange,
  allowCustom = true,
  className,
}: Props) {
  const [open, setOpen] = useState(false);
  const [customFrom, setCustomFrom] = useState(
    value.mode === "custom" ? value.from : addUtcDays(utcTodayIso(), -29),
  );
  const [customTo, setCustomTo] = useState(
    value.mode === "custom" ? value.to : utcTodayIso(),
  );
  const [relativeAmount, setRelativeAmount] = useState("5");
  const [relativeUnit, setRelativeUnit] = useState<"days" | "months" | "years">("months");

  useEffect(() => {
    if (value.mode === "custom") {
      setCustomFrom(value.from);
      setCustomTo(value.to);
    }
  }, [value]);

  const window = useMemo(() => resolveTimelineWindow(value), [value]);

  const applyPreset = (period: DashboardPeriod) => {
    onChange({ mode: "preset", period });
    setOpen(false);
  };

  const applyCustomRange = (e?: FormEvent) => {
    e?.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(customFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(customTo)) return;
    const from = customFrom <= customTo ? customFrom : customTo;
    const to = customFrom <= customTo ? customTo : customFrom;
    onChange({ mode: "custom", from, to });
    setOpen(false);
  };

  const applyRelative = () => {
    const n = Math.max(1, Math.min(3650, Math.floor(Number(relativeAmount)) || 1));
    const to = utcTodayIso();
    let from = to;
    if (relativeUnit === "days") from = addUtcDays(to, -(n - 1));
    else if (relativeUnit === "months") {
      const d = new Date(`${to}T12:00:00.000Z`);
      d.setUTCMonth(d.getUTCMonth() - n);
      d.setUTCDate(d.getUTCDate() + 1);
      from = d.toISOString().slice(0, 10);
    } else {
      const d = new Date(`${to}T12:00:00.000Z`);
      d.setUTCFullYear(d.getUTCFullYear() - n);
      d.setUTCDate(d.getUTCDate() + 1);
      from = d.toISOString().slice(0, 10);
    }
    onChange({ mode: "custom", from, to });
    setOpen(false);
  };

  return (
    <div className={cn("min-w-0", className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 max-w-full gap-1.5 rounded-lg px-2.5 text-xs font-medium"
          >
            <CalendarDays className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">{triggerLabel(value, window.label)}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[min(100vw-1.5rem,18.5rem)] p-3">
          <div className="grid grid-cols-2 gap-1">
            {PRESETS.map((period) => {
              const active = value.mode === "preset" && value.period === period;
              return (
                <button
                  key={period}
                  type="button"
                  onClick={() => applyPreset(period)}
                  className={cn(
                    "rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                    active
                      ? "bg-primary text-primary-foreground"
                      : "text-foreground hover:bg-muted",
                  )}
                >
                  {PERIOD_LABELS[period]}
                </button>
              );
            })}
          </div>

          {allowCustom ? (
            <div className="mt-3 space-y-2.5 border-t border-border/60 pt-3">
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground shrink-0">Last</span>
                <Input
                  type="number"
                  min={1}
                  max={3650}
                  value={relativeAmount}
                  onChange={(e) => setRelativeAmount(e.target.value)}
                  className="h-8 w-14 text-xs tabular-nums"
                />
                <select
                  value={relativeUnit}
                  onChange={(e) => setRelativeUnit(e.target.value as typeof relativeUnit)}
                  className="h-8 flex-1 rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="days">days</option>
                  <option value="months">months</option>
                  <option value="years">years</option>
                </select>
                <Button type="button" size="sm" variant="secondary" className="h-8 px-2.5 text-xs" onClick={applyRelative}>
                  Go
                </Button>
              </div>

              <form onSubmit={applyCustomRange} className="flex items-end gap-1.5">
                <label className="min-w-0 flex-1 space-y-1">
                  <span className="text-[11px] text-muted-foreground">From</span>
                  <Input
                    type="date"
                    value={customFrom}
                    max={utcTodayIso()}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="h-8 text-xs"
                  />
                </label>
                <label className="min-w-0 flex-1 space-y-1">
                  <span className="text-[11px] text-muted-foreground">To</span>
                  <Input
                    type="date"
                    value={customTo}
                    max={utcTodayIso()}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="h-8 text-xs"
                  />
                </label>
                <Button type="submit" size="sm" className="h-8 px-2.5 text-xs shrink-0">
                  Apply
                </Button>
              </form>
            </div>
          ) : null}
        </PopoverContent>
      </Popover>
    </div>
  );
}
