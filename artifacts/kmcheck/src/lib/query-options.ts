import type { UseQueryOptions } from "@tanstack/react-query";

/** Fields commonly shared across queries — kept separate from full UseQueryOptions to avoid polluting spreads. */
export interface SharedQueryExtras {
  staleTime?: number;
  gcTime?: number;
  refetchOnWindowFocus?: boolean;
  refetchOnMount?: boolean | "always";
  refetchOnReconnect?: boolean;
  retry?: boolean | number | ((failureCount: number, error: unknown) => boolean);
  refetchInterval?: number | false;
  refetchIntervalInBackground?: boolean;
}

/** Partial overrides for orval-generated hooks (they supply queryKey + queryFn). */
export function orvalQuery<TData, TError = unknown>(
  extras: SharedQueryExtras,
): UseQueryOptions<TData, TError> {
  return extras as unknown as UseQueryOptions<TData, TError>;
}

/** Spread shared timing/retry options into a typed useQuery call. */
export function spreadQueryExtras<TData, TError = unknown>(
  extras: SharedQueryExtras,
): Pick<UseQueryOptions<TData, TError>, keyof SharedQueryExtras> {
  return extras as Pick<UseQueryOptions<TData, TError>, keyof SharedQueryExtras>;
}

/** Marketing / legal pages — pricing, countries, etc. Rarely changes. */
export const STATIC_QUERY_OPTIONS: SharedQueryExtras = {
  staleTime: 30 * 60 * 1000,
  gcTime: 2 * 60 * 60 * 1000,
  refetchOnWindowFocus: false,
  refetchOnMount: false,
  refetchOnReconnect: false,
};

/**
 * Signed-in client area (dashboard / purchases).
 * Always refetch on mount so admin removals (e.g. pending VIN deleted) show up
 * immediately instead of a stale React Query cache.
 */
export const CLIENT_AREA_QUERY_OPTIONS: SharedQueryExtras = {
  staleTime: 0,
  gcTime: 10 * 60 * 1000,
  refetchOnWindowFocus: true,
  refetchOnMount: "always",
  refetchOnReconnect: true,
};

/**
 * Loyalty ladder — cheap SUM, but used on many signed-in marketing pages.
 * Short stale window avoids refetch-on-every-focus spam; unlock / payment
 * success still invalidates via refreshClientAreaAfterUnlock.
 */
export const LOYALTY_QUERY_OPTIONS: SharedQueryExtras = {
  staleTime: 45 * 1000,
  gcTime: 10 * 60 * 1000,
  refetchOnWindowFocus: false,
  refetchOnMount: true,
  refetchOnReconnect: true,
};

/** @deprecated Use CLIENT_AREA_QUERY_OPTIONS */
export const AUTH_QUERY_OPTIONS = CLIENT_AREA_QUERY_OPTIONS;

/**
 * Legacy checkout extras — prefer checkoutPublicSettingsQueryOptions for
 * /public-settings. Do not focus-refetch; charging always re-validates server-side.
 */
export const CHECKOUT_QUERY_OPTIONS: SharedQueryExtras = {
  staleTime: 5 * 60 * 1000,
  gcTime: 10 * 60 * 1000,
  refetchOnWindowFocus: false,
  refetchOnMount: false,
  refetchOnReconnect: true,
};

/**
 * VIN checkout peek — same VIN reuses cache across tab/page moves.
 * Payment create still re-probes server-side (with its own cache).
 */
export const VIN_PEEK_QUERY_OPTIONS: SharedQueryExtras = {
  staleTime: 5 * 60 * 1000,
  gcTime: 15 * 60 * 1000,
  refetchOnWindowFocus: false,
  refetchOnMount: false,
  refetchOnReconnect: true,
};
