import { useEffect, useMemo, useState, type FormEvent } from "react";
import { CalendarDays, Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  type DashboardPeriod,
  PERIOD_LABELS,
  utcLastYearStartIso,
  utcMonthsAgoMonthStartIso,
  utcYearStartIso,
} from "@/lib/admin-dashboard-stats";

export type TimelineSelection =
  | { mode: "preset"; period: DashboardPeriod }
  | { mode: "custom"; from: string; to: string };

/** Always-visible quick chips beside the trigger. */
const QUICK_CHIPS: DashboardPeriod[] = [
  "today",
  "week",
  "month",
  "quarter",
  "d180",
  "year",
  "lastYear",
];

/** Extra presets only inside the popover. */
const MORE_PRESETS: DashboardPeriod[] = [
  "yesterday",
  "d7",
  "d14",
  "d30",
  "d60",
  "lastMonth",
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
  const yearStart = utcYearStartIso(now);
  const lastYearStart = utcLastYearStartIso(now);
  const threeMonthsStart = utcMonthsAgoMonthStartIso(2, now);
  const sixMonthsStart = utcMonthsAgoMonthStartIso(5, now);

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
    quarter: { from: threeMonthsStart, to: today },
    d180: { from: sixMonthsStart, to: today },
    year: { from: yearStart, to: today },
    lastYear: { from: lastYearStart, to: addUtcDays(yearStart, -1) },
  };

  const w = map[selection.period];
  return {
    from: w.from,
    to: w.to,
    label: `${PERIOD_LABELS[selection.period]} · ${formatDay(w.from)} – ${formatDay(w.to)}`,
  };
}

function selectionKey(s: TimelineSelection): string {
  return s.mode === "preset" ? `p:${s.period}` : `c:${s.from}:${s.to}`;
}

type Props = {
  value: TimelineSelection;
  onChange: (next: TimelineSelection) => void;
  allowCustom?: boolean;
  /** Right-aligned, tighter chrome for page/header toolbars. */
  variant?: "default" | "navbar";
  className?: string;
};

export function AdminTimelinePicker({
  value,
  onChange,
  allowCustom = true,
  variant = "default",
  className,
}: Props) {
  const navbar = variant === "navbar";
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
  const activeKey = selectionKey(value);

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

  const PresetChip = ({ period }: { period: DashboardPeriod }) => {
    const active = activeKey === `p:${period}`;
    return (
      <button
        type="button"
        onClick={() => applyPreset(period)}
        className={cn(
          "inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors",
          active
            ? "bg-primary text-primary-foreground shadow-sm"
            : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground",
        )}
      >
        {active ? <Check className="h-3 w-3" /> : null}
        {PERIOD_LABELS[period]}
      </button>
    );
  };

  const calendarButton = (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn(
            "gap-1.5 rounded-xl border-border/70 bg-card/80 font-semibold shadow-sm hover:bg-card shrink-0",
            navbar ? "h-8 px-2" : "h-9 px-3 gap-2",
          )}
        >
          <CalendarDays className="h-3.5 w-3.5 text-primary" />
          <span
            className={cn(
              "truncate text-[12px]",
              navbar ? "max-w-[5.75rem]" : "max-w-[12rem] sm:max-w-[16rem]",
            )}
          >
            {value.mode === "preset" ? PERIOD_LABELS[value.period] : "Custom range"}
          </span>
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align={navbar ? "end" : "start"}
        className="w-[min(100vw-1.5rem,21rem)] rounded-2xl border-border/60 p-0 shadow-xl"
      >
        <div className="border-b border-border/50 px-3.5 py-2.5">
          <p className="text-[11px] text-muted-foreground leading-snug tabular-nums">{window.label}</p>
        </div>

        <div className="space-y-3 px-3.5 py-3">
          <div>
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
              Presets
            </p>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_CHIPS.map((p) => (
                <PresetChip key={p} period={p} />
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
              More
            </p>
            <div className="flex flex-wrap gap-1.5">
              {MORE_PRESETS.map((p) => (
                <PresetChip key={p} period={p} />
              ))}
            </div>
          </div>

          {allowCustom ? (
            <div className="space-y-2.5 border-t border-border/50 pt-3">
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
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-8 rounded-lg px-2.5 text-xs"
                  onClick={applyRelative}
                >
                  Apply
                </Button>
              </div>

              <form onSubmit={applyCustomRange} className="grid grid-cols-[1fr_1fr_auto] gap-1.5 items-end">
                <label className="space-y-1 min-w-0">
                  <span className="text-[10px] text-muted-foreground">From</span>
                  <Input
                    type="date"
                    value={customFrom}
                    max={utcTodayIso()}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="h-8 text-xs"
                  />
                </label>
                <label className="space-y-1 min-w-0">
                  <span className="text-[10px] text-muted-foreground">To</span>
                  <Input
                    type="date"
                    value={customTo}
                    max={utcTodayIso()}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="h-8 text-xs"
                  />
                </label>
                <Button type="submit" size="sm" className="h-8 rounded-lg px-2.5 text-xs">
                  Apply
                </Button>
              </form>
            </div>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );

  return (
    <div
      className={cn(
        "flex flex-col gap-1.5 min-w-0",
        navbar && "items-end gap-1",
        className,
      )}
    >
      <div
        className={cn(
          "flex items-center gap-1.5 min-w-0",
          navbar && "justify-end",
        )}
      >
        {/* Desktop: calendar beside chips. Mobile: calendar only in page-header top-right slot. */}
        {navbar ? calendarButton : (
          <div className="hidden md:block shrink-0">{calendarButton}</div>
        )}

        {!navbar ? (
          <div className="min-w-0 flex-1 overflow-x-auto overscroll-x-contain [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="flex w-max flex-nowrap items-center gap-1">
              {QUICK_CHIPS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => applyPreset(p)}
                  className={cn(
                    "shrink-0 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors",
                    activeKey === `p:${p}`
                      ? "bg-primary/15 text-primary"
                      : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                  )}
                >
                  {PERIOD_LABELS[p]}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {!navbar ? (
        <p className="text-[11px] text-muted-foreground tabular-nums truncate">{window.label}</p>
      ) : null}
    </div>
  );
}
