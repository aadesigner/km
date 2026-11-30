import { useGetCurrentPricing, useGetUserLoyalty, type PricingConfig, type LoyaltySnapshot } from "@workspace/api-client-react";
import { STATIC_QUERY_OPTIONS, LOYALTY_QUERY_OPTIONS, orvalQuery } from "@/lib/query-options";
import { DEFAULT_PRICING } from "@/lib/pricing-defaults";
import { formatDisplayPrice, normalizeCatalogPrice, roundCurrencyAmount } from "@/lib/format-display-price";
import { useAuth } from "@/lib/auth-context";

export interface DisplayPriceResult {
  displayPrice: number | null;
  /** Catalog list price (e.g. €29.99). */
  basePrice: number | null;
  /** Catalog sale price before loyalty (e.g. €15.99). */
  catalogSalePrice: number | null;
  /** True when catalog sale is on, or loyalty beats list price. */
  isDiscount: boolean;
  /** Catalog list → sale savings (excludes loyalty). */
  catalogDiscountAmount: number;
  /** Sale → loyalty savings; 0 when Level 0 / no loyalty drop. */
  loyaltyDiscountAmount: number;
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
      ...orvalQuery<LoyaltySnapshot>(LOYALTY_QUERY_OPTIONS),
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

  const catalogDiscountAmount =
    active.discountEnabled && basePrice != null && catalogSale != null
      ? Math.max(0, roundCurrencyAmount(basePrice - catalogSale))
      : 0;

  // Level 1+ only (€14.99 and below when sale is €15.99) — never fold into catalog Discount.
  const loyaltyDiscountAmount =
    loyaltyPrice != null && catalogSale != null && loyaltyPrice < catalogSale - 1e-9
      ? Math.max(0, roundCurrencyAmount(catalogSale - loyaltyPrice))
      : 0;

  const isDiscount =
    catalogDiscountAmount > 0
    || loyaltyDiscountAmount > 0
    || (loyaltyPrice != null && basePrice != null && loyaltyPrice < basePrice);

  return {
    displayPrice,
    basePrice,
    catalogSalePrice: catalogSale,
    isDiscount,
    catalogDiscountAmount,
    loyaltyDiscountAmount,
    loading: (isLoading && pricing == null) || (!!isSignedIn && loyaltyLoading && loyalty == null),
    currencySymbol,
    currency,
    fmtPrice,
    loyalty: isSignedIn && loyalty ? loyalty : null,
    loyaltyLoading: !!isSignedIn && loyaltyLoading,
  };
}
