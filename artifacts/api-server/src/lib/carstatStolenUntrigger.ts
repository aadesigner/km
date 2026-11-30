/**
 * Force Carstat reports to never show as currently stolen.
 * Carstat has no reliable "currently stolen" signal — clear baked-in false positives.
 */

/** system_logs.message — boot runs once when this is absent. */
export const CARSTAT_STOLEN_UNTRIGGER_V1_MARKER =
  "one_shot:carstat_stolen_untrigger_v1";

/** True when payload / provider is Carstat (VHR, USA, legacy lots) — not GetCar. */
export function isCarstatSourcedReport(
  data: Record<string, unknown>,
  providerName?: string | null,
): boolean {
  const ds = data.dataSource;
  if (ds === "carstat_vhr" || ds === "carstat_usa") return true;
  if (ds === "getcarapi") return false;
  if (Array.isArray(data.vhrReports) && data.vhrReports.length > 0) return true;
  if (data.vhrReport && typeof data.vhrReport === "object" && !Array.isArray(data.vhrReport)) {
    return true;
  }
  const p = String(providerName ?? "").toLowerCase();
  if (p.includes("carstat")) return true;
  return false;
}

export type CarstatStolenUntriggerResult = {
  changed: boolean;
  data: Record<string, unknown>;
  wasStolen: boolean;
};

/** Pure DB patch: clear only rows currently flagged stolen. */
export function untriggerCarstatStolen(
  input: Record<string, unknown>,
): CarstatStolenUntriggerResult {
  if (input.isStolen !== true) {
    return { changed: false, data: input, wasStolen: false };
  }
  return {
    changed: true,
    data: { ...input, isStolen: false },
    wasStolen: true,
  };
}

/** Serve-time guard — never show Carstat as stolen even before DB wipe. */
export function applyCarstatNotStolenForServe(
  data: Record<string, unknown>,
  providerName?: string | null,
): Record<string, unknown> {
  if (!isCarstatSourcedReport(data, providerName)) return data;
  if (data.isStolen === false) return data;
  return { ...data, isStolen: false };
}
