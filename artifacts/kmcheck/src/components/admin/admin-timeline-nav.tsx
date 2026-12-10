import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AdminTimelinePicker,
  type TimelineSelection,
} from "@/components/admin-timeline-picker";
import { cn } from "@/lib/utils";

type TimelineNavConfig = {
  value: TimelineSelection;
  onChange: (next: TimelineSelection) => void;
};

type RefreshNavConfig = {
  onRefresh: () => void;
  refreshing: boolean;
};

type TimelineNavContextValue = {
  timeline: TimelineNavConfig | null;
  refresh: RefreshNavConfig | null;
  setTimeline: (next: TimelineNavConfig | null) => void;
  setRefresh: (next: RefreshNavConfig | null) => void;
};

const AdminTimelineNavContext = createContext<TimelineNavContextValue | null>(null);

function timelineSelectionKey(value: TimelineSelection): string {
  return value.mode === "preset" ? `p:${value.period}` : `c:${value.from}:${value.to}`;
}

export function AdminTimelineNavProvider({ children }: { children: ReactNode }) {
  const [timeline, setTimelineState] = useState<TimelineNavConfig | null>(null);
  const [refresh, setRefreshState] = useState<RefreshNavConfig | null>(null);
  const setTimeline = useCallback((next: TimelineNavConfig | null) => {
    setTimelineState(next);
  }, []);
  const setRefresh = useCallback((next: RefreshNavConfig | null) => {
    setRefreshState((prev) => {
      if (prev == null && next == null) return prev;
      if (
        prev
        && next
        && prev.refreshing === next.refreshing
        && prev.onRefresh === next.onRefresh
      ) {
        return prev;
      }
      return next;
    });
  }, []);
  const value = useMemo(
    () => ({ timeline, refresh, setTimeline, setRefresh }),
    [timeline, refresh, setTimeline, setRefresh],
  );
  return (
    <AdminTimelineNavContext.Provider value={value}>
      {children}
    </AdminTimelineNavContext.Provider>
  );
}

function useTimelineNavContext(): TimelineNavContextValue {
  const ctx = useContext(AdminTimelineNavContext);
  if (!ctx) {
    throw new Error("AdminTimelineNavProvider missing");
  }
  return ctx;
}

/** Publish page timeline into the mobile page-header slot (not the sticky navbar). */
export function useAdminTimelineNavSlot(
  value: TimelineSelection,
  onChange: (next: TimelineSelection) => void,
): void {
  const { setTimeline } = useTimelineNavContext();
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const stableOnChange = useRef((next: TimelineSelection) => {
    onChangeRef.current(next);
  }).current;
  const selectionKey = timelineSelectionKey(value);

  useEffect(() => {
    setTimeline({ value, onChange: stableOnChange });
  }, [selectionKey, value, setTimeline, stableOnChange]);

  useEffect(() => () => setTimeline(null), [setTimeline]);
}

/** Publish refresh into the sticky mobile admin navbar (right end). */
export function useAdminMobileRefreshSlot(
  onRefresh: () => void,
  refreshing = false,
): void {
  const { setRefresh } = useTimelineNavContext();
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const stableOnRefresh = useRef(() => {
    onRefreshRef.current();
  }).current;

  useEffect(() => {
    setRefresh({
      onRefresh: stableOnRefresh,
      refreshing,
    });
  }, [refreshing, setRefresh, stableOnRefresh]);

  useEffect(() => () => setRefresh(null), [setRefresh]);
}

/** Compact timeline for the page header on mobile (md:hidden at call site). */
export function AdminMobileTimelineHeaderSlot({ className }: { className?: string }) {
  const { timeline } = useTimelineNavContext();
  if (!timeline) return null;
  return (
    <AdminTimelinePicker
      variant="navbar"
      value={timeline.value}
      onChange={timeline.onChange}
      className={cn("max-w-[11.5rem]", className)}
    />
  );
}

/** Refresh control for the sticky mobile admin header (right end). */
export function AdminMobileRefreshNavSlot() {
  const { refresh } = useTimelineNavContext();
  if (!refresh) return null;
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => refresh.onRefresh()}
      disabled={refresh.refreshing}
      className="h-8 gap-1.5 rounded-xl px-2.5 text-xs shrink-0"
      aria-label="Refresh"
    >
      <RefreshCw className={cn("h-3.5 w-3.5", refresh.refreshing && "animate-spin")} />
    </Button>
  );
}
