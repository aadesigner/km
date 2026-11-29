import { useGetCurrentPricing, useGetUserLoyalty, type PricingConfig, type LoyaltySnapshot } from "@workspace/api-client-react";
import { STATIC_QUERY_OPTIONS, CLIENT_AREA_QUERY_OPTIONS, orvalQuery } from "@/lib/query-options";
import { DEFAULT_PRICING } from "@/lib/pricing-defaults";
import { formatDisplayPrice, normalizeCatalogPrice, roundCurrencyAmount } from "@/lib/format-display-price";
import { useAuth } from "@/lib/auth-context";

export interface DisplayPriceResult {
  displayPrice: number | null;
  basePrice: number | null;
  isDiscount: boolean;
  loading: boolean;
  currencySymbol: string;
  currency: string;
  fmtPrice: (amount: number) => string;
  /** Present when signed in and loyalty loaded. */
  loyalty: LoyaltySnapshot | null;
  loyaltyLoading: boolean;
}

export function useDisplayPrice(): DisplayPriceResult {
  const { isSignedIn } = useAuth();
  const { data: pricing, isLoading } = useGetCurrentPricing({
    query: orvalQuery<PricingConfig>(STATIC_QUERY_OPTIONS),
  });
  const { data: loyalty, isLoading: loyaltyLoading } = useGetUserLoyalty({
    query: {
      ...orvalQuery<LoyaltySnapshot>(CLIENT_AREA_QUERY_OPTIONS),
      enabled: !!isSignedIn,
    },
  });

  // Match server: always show catalog defaults when `/api/payments/current-pricing` is slow or unreachable.
  const active = pricing ?? DEFAULT_PRICING;

  const currency = active.currency ?? DEFAULT_PRICING.currency;
  const currencySymbol =
    currency === "EUR" ? "€"
    : currency === "USD" ? "$"
    : currency;

  const fmtPrice = (amount: number): string => formatDisplayPrice(amount, currencySymbol);

  const catalogSale = normalizeCatalogPrice(
    active.discountEnabled ? active.discountPrice : active.basePrice,
    active.discountEnabled ? "sale" : "list",
  );
  const basePrice = normalizeCatalogPrice(active.basePrice, "list");

  // Loyalty next price must NOT go through normalizeCatalogPrice (snaps 14.99→15.99).
  const loyaltyPrice =
    isSignedIn && loyalty?.nextPrice != null
      ? roundCurrencyAmount(loyalty.nextPrice)
      : null;

  const displayPrice = loyaltyPrice ?? catalogSale;
  const isDiscount = loyaltyPrice != null
    ? basePrice != null && displayPrice < basePrice
    : active.discountEnabled;

  return {
    displayPrice,
    basePrice,
    isDiscount,
    loading: (isLoading && pricing == null) || (!!isSignedIn && loyaltyLoading && loyalty == null),
    currencySymbol,
    currency,
    fmtPrice,
    loyalty: isSignedIn && loyalty ? loyalty : null,
    loyaltyLoading: !!isSignedIn && loyaltyLoading,
  };
}
