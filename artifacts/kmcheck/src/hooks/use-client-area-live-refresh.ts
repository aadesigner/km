import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth-context";
import { normalizeClientPath } from "@/lib/dashboard-nav";
import { refetchClientAreaQueries } from "@/lib/client-area-queries";

const VISIBILITY_REFETCH_MS = 90_000;

function isClientAreaPath(path: string, lang: string): boolean {
  const base = `/${lang}`;
  return (
    path === `${base}/dashboard`
    || path.startsWith(`${base}/dashboard/`)
    || path === `${base}/purchases`
    || path.startsWith(`${base}/purchases/`)
  );
}

function clientAreaPathKey(path: string): string | null {
  const lang = path.split("/")[1];
  if (!lang || !isClientAreaPath(path, lang)) return null;
  return lang;
}

/**
 * Keep client-area data fresh after idle tab return / remount.
 * Always refreshes auth (/auth/me) so credit balance updates after admin adjusts
 * credits — that value lives in AuthContext + localStorage, not React Query.
 */
export function useClientAreaLiveRefresh(): void {
  const queryClient = useQueryClient();
  const { isSignedIn, isLoaded, refreshUser } = useAuth();
  const lastRefetchAtRef = useRef(0);

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;

    const path = normalizeClientPath(window.location.pathname);
    if (!clientAreaPathKey(path)) return;

    // Credits + reports: pull once on client-area entry (not again on every focus).
    void refreshUser();
    lastRefetchAtRef.current = Date.now();
    refetchClientAreaQueries(queryClient);

    const maybeRefetch = () => {
      const now = Date.now();
      if (now - lastRefetchAtRef.current < VISIBILITY_REFETCH_MS) return;
      lastRefetchAtRef.current = now;
      void refreshUser();
      refetchClientAreaQueries(queryClient);
    };

    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const current = normalizeClientPath(window.location.pathname);
      if (!clientAreaPathKey(current)) return;
      maybeRefetch();
    };

    document.addEventListener("visibilitychange", onVisible);
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      onVisible();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [isLoaded, isSignedIn, queryClient, refreshUser]);
}
