import type { QueryClient } from "@tanstack/react-query";

/** React Query keys for signed-in dashboard / purchases — always treat as live data. */
export const CLIENT_AREA_QUERY_ROOTS = [
  "/api/user/history",
  "/api/user/stats",
  "/api/user/payments",
  "/api/user/loyalty",
] as const;

export function invalidateClientAreaQueries(queryClient: QueryClient): void {
  for (const root of CLIENT_AREA_QUERY_ROOTS) {
    void queryClient.invalidateQueries({ queryKey: [root], refetchType: "all" });
  }
}

export function refetchClientAreaQueries(queryClient: QueryClient): void {
  for (const root of CLIENT_AREA_QUERY_ROOTS) {
    // cancelRefetch: false — don't abort an in-flight focus refetch and restart it
    // (that made history/stats flip fetching and swallowed pager clicks).
    void queryClient.refetchQueries({ queryKey: [root], type: "active", cancelRefetch: false });
  }
}

/**
 * After a purchase / VIN unlock, force-refresh client-area data.
 * `refetchType: "all"` also refreshes inactive cached queries so a newly
 * unlocked VIN shows up when the user returns to the dashboard.
 */
export function refreshClientAreaAfterUnlock(queryClient: QueryClient): void {
  for (const root of CLIENT_AREA_QUERY_ROOTS) {
    void queryClient.invalidateQueries({ queryKey: [root], refetchType: "all" });
  }
}
