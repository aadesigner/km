import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearPersistedPaymentGateways,
  isPublicPaymentSettingsHydrated,
  parsePublicPaymentGateways,
  paymentGatewaysAnyConfigured,
  persistPaymentGateways,
  readPersistedPaymentGateways,
  resolvePublicPaymentGateways,
  shouldShowPaymentNotConfigured,
  withStickyPaymentGateways,
} from "@/lib/public-settings";

afterEach(() => {
  clearPersistedPaymentGateways();
  vi.unstubAllGlobals();
});

describe("isPublicPaymentSettingsHydrated", () => {
  it("treats OAuth-only seed (dataUpdatedAt 0, no providers) as not ready", () => {
    expect(
      isPublicPaymentSettingsHydrated(
        { paypalClientId: null, pokEnabled: false },
        { isLoading: false, dataUpdatedAt: 0 },
      ),
    ).toBe(false);
  });

  it("is ready after a real API fetch even when PayPal is unset", () => {
    expect(
      isPublicPaymentSettingsHydrated(
        { paypalClientId: null, pokEnabled: false },
        { isLoading: false, dataUpdatedAt: 1_700_000_000_000 },
      ),
    ).toBe(true);
  });

  it("is ready early if provider fields are already present", () => {
    expect(
      isPublicPaymentSettingsHydrated(
        { paypalClientId: "AZl-test", pokEnabled: false },
        { isLoading: false, dataUpdatedAt: 0 },
      ),
    ).toBe(true);
    expect(
      isPublicPaymentSettingsHydrated(
        { paypalClientId: null, pokEnabled: true },
        { isLoading: false, dataUpdatedAt: 0 },
      ),
    ).toBe(true);
  });

  it("is not ready while loading or missing settings", () => {
    expect(
      isPublicPaymentSettingsHydrated(undefined, { isLoading: true, dataUpdatedAt: 0 }),
    ).toBe(false);
    expect(
      isPublicPaymentSettingsHydrated(null, { isLoading: false, dataUpdatedAt: 0 }),
    ).toBe(false);
  });
});

describe("resolvePublicPaymentGateways", () => {
  it("keeps sticky gateways when live briefly returns all-off", () => {
    const sticky = { paypalClientId: "AZl-live", pokEnabled: true };
    const live = { paypalClientId: null, pokEnabled: false };
    expect(resolvePublicPaymentGateways(live, sticky)).toEqual(sticky);
  });

  it("prefers live when any gateway is on", () => {
    const sticky = { paypalClientId: "old", pokEnabled: false };
    const live = { paypalClientId: null, pokEnabled: true };
    expect(resolvePublicPaymentGateways(live, sticky)).toEqual(live);
  });
});

describe("shouldShowPaymentNotConfigured", () => {
  it("does not flash while fetching even if live looks empty", () => {
    expect(
      shouldShowPaymentNotConfigured(
        { paypalClientId: null, pokEnabled: false },
        { isLoading: false, isFetching: true, isError: false, dataUpdatedAt: 99 },
      ),
    ).toBe(false);
  });

  it("hides banner when sticky session still has a gateway", () => {
    const store: Record<string, string> = {};
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => { store[k] = v; },
      removeItem: (k: string) => { delete store[k]; },
    });
    persistPaymentGateways({ paypalClientId: null, pokEnabled: true });
    expect(readPersistedPaymentGateways()?.pokEnabled).toBe(true);
    expect(
      shouldShowPaymentNotConfigured(
        { paypalClientId: null, pokEnabled: false },
        { isLoading: false, isFetching: false, isError: false, dataUpdatedAt: 99 },
      ),
    ).toBe(false);
  });

  it("shows banner only when hydrated live+sticky are both empty", () => {
    expect(
      shouldShowPaymentNotConfigured(
        { paypalClientId: null, pokEnabled: false },
        { isLoading: false, isFetching: false, isError: false, dataUpdatedAt: 99 },
      ),
    ).toBe(true);
  });

  it("parses paypal client ids", () => {
    expect(parsePublicPaymentGateways({ paypalClientId: "  x  ", pokEnabled: false })).toEqual({
      paypalClientId: "x",
      pokEnabled: false,
    });
    expect(paymentGatewaysAnyConfigured({ paypalClientId: "x", pokEnabled: false })).toBe(true);
  });

  it("withStickyPaymentGateways restores POK after truncated cache blip", () => {
    const store: Record<string, string> = {};
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => { store[k] = v; },
      removeItem: (k: string) => { delete store[k]; },
    });
    persistPaymentGateways({ paypalClientId: "AZl", pokEnabled: true });
    // Analytics-only cache shape used to wipe payment fields on the shared query key.
    const truncated = { analyticsGtmEnabled: true, paypalClientId: null, pokEnabled: false };
    const merged = withStickyPaymentGateways(truncated);
    expect(merged?.pokEnabled).toBe(true);
    expect(merged?.paypalClientId).toBe("AZl");
    expect(merged?.analyticsGtmEnabled).toBe(true);
  });
});
