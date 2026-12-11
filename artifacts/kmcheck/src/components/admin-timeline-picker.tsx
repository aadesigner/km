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
  "yesterday",
  "week",
  "month",
  "quarter",
  "d180",
  "year",
  "lastYear",
];

/** Calendar-aligned presets inside the popover (includes quick set). */
const CALENDAR_PRESETS: DashboardPeriod[] = [
  "today",
  "yesterday",
  "week",
  "month",
  "lastMonth",
  "quarter",
  "d180",
  "year",
  "lastYear",
];

/** Rolling lookbacks inside the popover. */
const ROLLING_PRESETS: DashboardPeriod[] = ["d7", "d14", "d30", "d60"];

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

function formatDayShort(iso: string): string {
  const d = new Date(`${iso}T12:00:00.000Z`);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function normalizeRange(from: string, to: string): { from: string; to: string } {
  return from <= to ? { from, to } : { from: to, to: from };
}

function relativeRange(
  amount: number,
  unit: "days" | "months" | "years",
  today = utcTodayIso(),
): { from: string; to: string } {
  const n = Math.max(1, Math.min(3650, Math.floor(amount) || 1));
  if (unit === "days") return { from: addUtcDays(today, -(n - 1)), to: today };
  if (unit === "months") {
    const d = new Date(`${today}T12:00:00.000Z`);
    d.setUTCMonth(d.getUTCMonth() - n);
    d.setUTCDate(d.getUTCDate() + 1);
    return { from: d.toISOString().slice(0, 10), to: today };
  }
  const d = new Date(`${today}T12:00:00.000Z`);
  d.setUTCFullYear(d.getUTCFullYear() - n);
  d.setUTCDate(d.getUTCDate() + 1);
  return { from: d.toISOString().slice(0, 10), to: today };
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

function presetRangeHint(period: DashboardPeriod): string {
  const w = resolveTimelineWindow({ mode: "preset", period });
  if (w.from === w.to) return formatDayShort(w.from);
  return `${formatDayShort(w.from)} – ${formatDayShort(w.to)}`;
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
  const currentWindow = useMemo(() => resolveTimelineWindow(value), [value]);
  const [customFrom, setCustomFrom] = useState(currentWindow.from);
  const [customTo, setCustomTo] = useState(currentWindow.to);
  const [relativeAmount, setRelativeAmount] = useState("5");
  const [relativeUnit, setRelativeUnit] = useState<"days" | "months" | "years">("months");

  // Seed editors from the active window whenever the popover opens.
  useEffect(() => {
    if (!open) return;
    setCustomFrom(currentWindow.from);
    setCustomTo(currentWindow.to);
  }, [open, currentWindow.from, currentWindow.to]);

  const activeKey = selectionKey(value);

  const draftCustom = useMemo(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(customFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(customTo)) {
      return null;
    }
    return normalizeRange(customFrom, customTo);
  }, [customFrom, customTo]);

  const draftRelative = useMemo(() => {
    const n = Number(relativeAmount);
    if (!Number.isFinite(n) || n < 1) return null;
    return relativeRange(n, relativeUnit);
  }, [relativeAmount, relativeUnit]);

  const applyPreset = (period: DashboardPeriod) => {
    onChange({ mode: "preset", period });
    setOpen(false);
  };

  const applyCustomRange = (e?: FormEvent) => {
    e?.preventDefault();
    if (!draftCustom) return;
    onChange({ mode: "custom", from: draftCustom.from, to: draftCustom.to });
    setOpen(false);
  };

  const applyRelative = () => {
    if (!draftRelative) return;
    onChange({ mode: "custom", from: draftRelative.from, to: draftRelative.to });
    setOpen(false);
  };

  const PresetTile = ({ period }: { period: DashboardPeriod }) => {
    const active = activeKey === `p:${period}`;
    return (
      <button
        type="button"
        onClick={() => applyPreset(period)}
        className={cn(
          "group flex min-w-0 flex-col items-start gap-0.5 rounded-xl border px-2.5 py-2 text-left transition-colors",
          active
            ? "border-primary/40 bg-primary text-primary-foreground shadow-sm"
            : "border-border/60 bg-card/70 text-foreground hover:border-primary/30 hover:bg-muted/70",
        )}
      >
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold leading-none">
          {active ? <Check className="h-3 w-3 shrink-0" /> : null}
          <span className="truncate">{PERIOD_LABELS[period]}</span>
        </span>
        <span
          className={cn(
            "w-full truncate text-[10px] tabular-nums leading-tight",
            active ? "text-primary-foreground/80" : "text-muted-foreground",
          )}
        >
          {presetRangeHint(period)}
        </span>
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
        className="w-[min(100vw-1.5rem,22.5rem)] rounded-2xl border-border/60 p-0 shadow-xl"
      >
        <div className="border-b border-border/50 px-3.5 py-3">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
            Selected
          </p>
          <p className="mt-1 text-[13px] font-semibold leading-snug">
            {value.mode === "preset" ? PERIOD_LABELS[value.period] : "Custom range"}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums leading-snug">
            {formatDay(currentWindow.from)} – {formatDay(currentWindow.to)}
            <span className="text-muted-foreground/70">
              {" "}· {daysInclusive(currentWindow.from, currentWindow.to)}d
            </span>
          </p>
        </div>

        <div className="max-h-[min(70vh,28rem)] space-y-3.5 overflow-y-auto overscroll-contain px-3.5 py-3">
          <div>
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
              Calendar
            </p>
            <div className="grid grid-cols-3 gap-1.5">
              {CALENDAR_PRESETS.map((p) => (
                <PresetTile key={p} period={p} />
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
              Rolling
            </p>
            <div className="grid grid-cols-4 gap-1.5">
              {ROLLING_PRESETS.map((p) => (
                <PresetTile key={p} period={p} />
              ))}
            </div>
          </div>

          {allowCustom ? (
            <div className="space-y-2.5 border-t border-border/50 pt-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                Custom
              </p>

              <div className="rounded-xl border border-border/60 bg-muted/20 p-2.5 space-y-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground shrink-0">Last</span>
                  <Input
                    type="number"
                    min={1}
                    max={3650}
                    value={relativeAmount}
                    onChange={(e) => setCustomAmountSafe(e.target.value, setRelativeAmount)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        applyRelative();
                      }
                    }}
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
                    disabled={!draftRelative}
                    onClick={applyRelative}
                  >
                    Go
                  </Button>
                </div>
                {draftRelative ? (
                  <p className="text-[10px] text-muted-foreground tabular-nums">
                    {formatDay(draftRelative.from)} – {formatDay(draftRelative.to)}
                    {" "}· {daysInclusive(draftRelative.from, draftRelative.to)}d
                  </p>
                ) : null}
              </div>

              <form
                onSubmit={applyCustomRange}
                className="rounded-xl border border-border/60 bg-muted/20 p-2.5 space-y-2"
              >
                <div className="grid grid-cols-[1fr_1fr_auto] gap-1.5 items-end">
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
                  <Button
                    type="submit"
                    size="sm"
                    className="h-8 rounded-lg px-2.5 text-xs"
                    disabled={!draftCustom}
                  >
                    Go
                  </Button>
                </div>
                {draftCustom ? (
                  <p className="text-[10px] text-muted-foreground tabular-nums">
                    {formatDay(draftCustom.from)} – {formatDay(draftCustom.to)}
                    {" "}· {daysInclusive(draftCustom.from, draftCustom.to)}d
                  </p>
                ) : (
                  <p className="text-[10px] text-amber-700 dark:text-amber-400">Pick valid dates</p>
                )}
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
        <p className="text-[11px] text-muted-foreground tabular-nums truncate">{currentWindow.label}</p>
      ) : null}
    </div>
  );
}

function setCustomAmountSafe(raw: string, setValue: (next: string) => void) {
  if (raw === "") {
    setValue("");
    return;
  }
  if (!/^\d{1,4}$/.test(raw)) return;
  setValue(raw);
}
