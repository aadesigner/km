import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  AdminTimelinePicker,
  type TimelineSelection,
} from "@/components/admin-timeline-picker";

type TimelineNavConfig = {
  value: TimelineSelection;
  onChange: (next: TimelineSelection) => void;
};

type TimelineNavContextValue = {
  config: TimelineNavConfig | null;
  setConfig: (next: TimelineNavConfig | null) => void;
};

const AdminTimelineNavContext = createContext<TimelineNavContextValue | null>(null);

export function AdminTimelineNavProvider({ children }: { children: ReactNode }) {
  const [config, setConfigState] = useState<TimelineNavConfig | null>(null);
  const setConfig = useCallback((next: TimelineNavConfig | null) => {
    setConfigState(next);
  }, []);
  const value = useMemo(() => ({ config, setConfig }), [config, setConfig]);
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

/** Publish page timeline state into the mobile admin navbar slot. */
export function useAdminTimelineNavSlot(
  value: TimelineSelection,
  onChange: (next: TimelineSelection) => void,
): void {
  const { setConfig } = useTimelineNavContext();

  useEffect(() => {
    setConfig({ value, onChange });
    return () => setConfig(null);
  }, [value, onChange, setConfig]);
}

/** Compact timeline control for the sticky mobile admin header (right end). */
export function AdminTimelineNavSlot() {
  const { config } = useTimelineNavContext();
  if (!config) return null;
  return (
    <AdminTimelinePicker
      variant="navbar"
      value={config.value}
      onChange={config.onChange}
      className="max-w-[11.5rem]"
    />
  );
}
