import type { QueryClient } from "@tanstack/react-query";
import { STATIC_QUERY_OPTIONS } from "@/lib/query-options";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

/** Single React Query key for GET /api/payments/public-settings (all consumers share cache). */
export const PUBLIC_SETTINGS_QUERY_KEY = ["/api/payments/public-settings"] as const;

export type PublicSettingsPayload = Record<string, unknown>;

export type OAuthPublicFlags = {
  googleEnabled: boolean;
  facebookEnabled: boolean;
  linkedinEnabled: boolean;
};

const OAUTH_FLAGS_SESSION_KEY = "kmcheck_oauth_public_flags";

export function parseOAuthPublicFlags(payload: PublicSettingsPayload | undefined): OAuthPublicFlags {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { googleEnabled: false, facebookEnabled: false, linkedinEnabled: false };
  }
  return {
    googleEnabled: !!payload.googleEnabled,
    facebookEnabled: !!payload.facebookEnabled,
    linkedinEnabled: !!payload.linkedinEnabled,
  };
}

/** Last known-good OAuth flags from a successful public-settings response (survives refetch blips). */
export function readPersistedOAuthFlags(): OAuthPublicFlags | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(OAUTH_FLAGS_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OAuthPublicFlags>;
    const flags: OAuthPublicFlags = {
      googleEnabled: !!parsed.googleEnabled,
      facebookEnabled: !!parsed.facebookEnabled,
      linkedinEnabled: !!parsed.linkedinEnabled,
    };
    return flags.googleEnabled || flags.facebookEnabled || flags.linkedinEnabled ? flags : null;
  } catch {
    return null;
  }
}

export function persistOAuthFlags(flags: OAuthPublicFlags): void {
  if (typeof sessionStorage === "undefined") return;
  if (flags.googleEnabled || flags.facebookEnabled || flags.linkedinEnabled) {
    sessionStorage.setItem(OAUTH_FLAGS_SESSION_KEY, JSON.stringify(flags));
  } else {
    sessionStorage.removeItem(OAUTH_FLAGS_SESSION_KEY);
  }
}

export function oauthFlagsAnyEnabled(flags: OAuthPublicFlags | null | undefined): boolean {
  return !!(flags?.googleEnabled || flags?.facebookEnabled || flags?.linkedinEnabled);
}

/** Seed React Query from session so OAuth buttons survive a full reload after cancel/back. */
export function readPersistedOAuthAsPublicSettings(): PublicSettingsPayload | undefined {
  const flags = readPersistedOAuthFlags();
  if (!flags) return undefined;
  return {
    googleEnabled: flags.googleEnabled,
    facebookEnabled: flags.facebookEnabled,
    linkedinEnabled: flags.linkedinEnabled,
  };
}

/**
 * Prefer a live API response when it enables providers. If the API suddenly returns all-off
 * but we recently had providers enabled, keep the cached flags (transient refetch blip).
 */
export function resolveOAuthPublicFlags(
  live: OAuthPublicFlags | null,
  cached: OAuthPublicFlags | null,
): OAuthPublicFlags {
  const empty: OAuthPublicFlags = { googleEnabled: false, facebookEnabled: false, linkedinEnabled: false };
  if (!live) return cached ?? empty;
  if (oauthFlagsAnyEnabled(live)) return live;
  if (oauthFlagsAnyEnabled(cached)) return cached!;
  return live;
}

const PAYMENT_GATEWAYS_SESSION_KEY = "kmcheck_payment_public_gateways";

export type PublicPaymentGateways = {
  paypalClientId: string | null;
  pokEnabled: boolean;
};

export function parsePublicPaymentGateways(
  payload: PublicSettingsPayload | { paypalClientId?: string | null; pokEnabled?: boolean } | null | undefined,
): PublicPaymentGateways {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { paypalClientId: null, pokEnabled: false };
  }
  const rawId = "paypalClientId" in payload ? payload.paypalClientId : null;
  const paypalClientId = typeof rawId === "string" && rawId.trim() ? rawId.trim() : null;
  return {
    paypalClientId,
    pokEnabled: payload.pokEnabled === true,
  };
}

export function paymentGatewaysAnyConfigured(
  gateways: PublicPaymentGateways | null | undefined,
): boolean {
  return !!(gateways?.pokEnabled || gateways?.paypalClientId);
}

/** Last known-good PayPal/POK flags — survives a transient all-off public-settings blip. */
export function readPersistedPaymentGateways(): PublicPaymentGateways | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(PAYMENT_GATEWAYS_SESSION_KEY);
    if (!raw) return null;
    const parsed = parsePublicPaymentGateways(JSON.parse(raw) as PublicSettingsPayload);
    return paymentGatewaysAnyConfigured(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function persistPaymentGateways(gateways: PublicPaymentGateways): void {
  if (typeof sessionStorage === "undefined") return;
  if (paymentGatewaysAnyConfigured(gateways)) {
    sessionStorage.setItem(PAYMENT_GATEWAYS_SESSION_KEY, JSON.stringify(gateways));
  }
}

export function clearPersistedPaymentGateways(): void {
  if (typeof sessionStorage === "undefined") return;
  sessionStorage.removeItem(PAYMENT_GATEWAYS_SESSION_KEY);
}

/**
 * Prefer live gateways when any are on. If the API briefly returns all-off after we
 * already knew a gateway was live, keep the sticky flags (tab-focus refetch blip).
 */
export function resolvePublicPaymentGateways(
  live: PublicPaymentGateways | null | undefined,
  cached: PublicPaymentGateways | null,
): PublicPaymentGateways {
  const empty: PublicPaymentGateways = { paypalClientId: null, pokEnabled: false };
  if (!live) return cached ?? empty;
  if (paymentGatewaysAnyConfigured(live)) return live;
  if (paymentGatewaysAnyConfigured(cached)) return cached!;
  return live;
}

/**
 * Overlay sticky PayPal/POK onto a live payload when the live object briefly
 * lacks gateways (shared-cache blip). Other fields stay as returned by the API.
 */
export function withStickyPaymentGateways<T extends {
  paypalClientId?: string | null;
  pokEnabled?: boolean;
}>(settings: T | null | undefined): T | null | undefined {
  if (!settings) return settings;
  const live = parsePublicPaymentGateways(settings);
  if (paymentGatewaysAnyConfigured(live)) return settings;
  const sticky = readPersistedPaymentGateways();
  if (!paymentGatewaysAnyConfigured(sticky)) return settings;
  return {
    ...settings,
    paypalClientId: sticky!.paypalClientId ?? settings.paypalClientId ?? null,
    pokEnabled: sticky!.pokEnabled === true,
  };
}

export async function fetchPublicSettings(signal?: AbortSignal): Promise<PublicSettingsPayload> {
  const r = await fetch(`${basePath}/api/payments/public-settings`, {
    signal,
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`public_settings_${r.status}`);
  const json = await r.json() as PublicSettingsPayload;
  const flags = parseOAuthPublicFlags(json);
  if (oauthFlagsAnyEnabled(flags)) {
    persistOAuthFlags(flags);
  }
  const gateways = parsePublicPaymentGateways(json);
  if (paymentGatewaysAnyConfigured(gateways)) {
    persistPaymentGateways(gateways);
  }
  return json;
}

/**
 * OAuth session seeds use initialDataUpdatedAt: 0 and omit PayPal/POK fields.
 * Until a real /public-settings fetch lands (dataUpdatedAt > 0), treat payment
 * config as still loading — never as "not configured".
 */
export function isPublicPaymentSettingsHydrated(
  settings: { paypalClientId?: string | null; pokEnabled?: boolean } | null | undefined,
  opts: { isLoading: boolean; dataUpdatedAt: number },
): boolean {
  if (opts.isLoading || !settings) return false;
  if (opts.dataUpdatedAt > 0) return true;
  // Already have provider fields (e.g. partial cache merge) — safe to proceed.
  return !!settings.paypalClientId || settings.pokEnabled === true;
}

/**
 * True only when settings are hydrated and every known source says no gateway —
 * never while a refetch is in flight, and never if sticky session still has one.
 */
export function shouldShowPaymentNotConfigured(
  settings: { paypalClientId?: string | null; pokEnabled?: boolean } | null | undefined,
  opts: {
    isLoading: boolean;
    isFetching?: boolean;
    isError?: boolean;
    dataUpdatedAt: number;
  },
): boolean {
  if (opts.isError || opts.isFetching || !isPublicPaymentSettingsHydrated(settings, opts)) {
    return false;
  }
  const resolved = resolvePublicPaymentGateways(
    parsePublicPaymentGateways(settings),
    readPersistedPaymentGateways(),
  );
  return !paymentGatewaysAnyConfigured(resolved);
}

export function publicSettingsQueryOptions() {
  const persisted = readPersistedOAuthAsPublicSettings();
  return {
    queryKey: PUBLIC_SETTINGS_QUERY_KEY,
    queryFn: ({ signal }: { signal?: AbortSignal }) => fetchPublicSettings(signal),
    initialData: persisted,
    initialDataUpdatedAt: persisted ? 0 : undefined,
    placeholderData: (previous: PublicSettingsPayload | undefined) =>
      previous ?? readPersistedOAuthAsPublicSettings(),
    // Keep short so Meta Pixel / GA / GTM ID changes from admin apply without a long stale window.
    staleTime: 30_000,
    gcTime: 30 * 60_000,
    refetchOnWindowFocus: true,
    retry: 2,
    retryDelay: 400,
  };
}

/**
 * Checkout / credits — payment create always re-validates server-side.
 * No tab-focus refetch (avoids false "unavailable"). refetchOnMount stays true so
 * an OAuth-only initialData seed (dataUpdatedAt 0 → stale) still loads real PayPal/POK once.
 */
export function checkoutPublicSettingsQueryOptions() {
  return {
    ...publicSettingsQueryOptions(),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    refetchOnMount: true as const,
    refetchOnReconnect: true,
  };
}

/** Idle warm-cache for marketing + client shells. */
export function prefetchPublicSettings(queryClient: QueryClient): void {
  void queryClient.prefetchQuery({
    ...publicSettingsQueryOptions(),
    ...STATIC_QUERY_OPTIONS,
  });
}
