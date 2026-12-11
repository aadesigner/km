import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from "react";
import { useTranslation } from "@/i18n/context";
import { useAuth } from "@/lib/auth-context";
import { useLocation } from "wouter";
import { useDisplayPrice } from "@/hooks/use-display-price";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SEOHead } from "@/components/seo";
import { PriceAmount } from "@/components/marketing-price";
import { parseLangFromPath } from "@/lib/seo-config";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Check, CheckCircle2, Tag, X, Loader2, ShieldCheck,
  Lock, Gauge, AlertTriangle, Users, Car, Zap, TrendingUp, ChevronDown, CreditCard, Coins,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useLightMotion } from "@/hooks/use-light-motion";
import { translateClientError, translateCouponError } from "@/lib/translate-client-error";
import { useQueryRecovery } from "@/hooks/use-query-recovery";
import { VIN_PEEK_QUERY_OPTIONS, spreadQueryExtras } from "@/lib/query-options";
import {
  checkoutPublicSettingsQueryOptions,
  isPublicPaymentSettingsHydrated,
  shouldShowPaymentNotConfigured,
  withStickyPaymentGateways,
} from "@/lib/public-settings";
import { refreshClientAreaAfterUnlock } from "@/lib/client-area-queries";
import { invalidateVinReportCaches } from "@/lib/vin-report-cache";
import { getCheckoutAttribution } from "@/lib/acquisition";
import {
  trackMetaViewContent,
  trackMetaInitiateCheckout,
  trackMetaPurchase,
} from "@/lib/meta-pixel";
import { trackGoogleAdsPurchase } from "@/lib/google-ads";
import {
  formatVehicleTitle,
  isTrustworthyVinDecode,
  peekMatchesVin,
  shouldShowPendingVinDoubleCheck,
} from "@/lib/vin-decode-preview";
import { isVehicleTooOldForLookup } from "@workspace/vin-decode";
import {
  CHECKOUT_VIN_KEY,
  PENDING_VIN_KEY,
  clearCheckoutPaymentResumeState,
  consumeCheckoutPrefillOnly,
  markPaypalCheckoutAwaitingApproval,
  markPaypalCheckoutCapturePending,
  normalizeCheckoutVin,
  assignGuestVinAuth,
  persistVinForCheckout,
  resolveCheckoutPrefillVin,
  readPaypalCheckoutSession,
  shouldResumePaypalCapture,
} from "@/lib/checkout-vin-flow";
import {
  clearPokCheckoutSession,
  confirmPokOrderWithRetry,
  markPokCheckoutAwaitingConfirm,
  readPokCheckoutSession,
  writePokCheckoutSession,
} from "@/lib/pok-checkout-confirm";
import { cn } from "@/lib/utils";
import { VinLookupDisabledBanner } from "@/components/vin-lookup-disabled-banner";
import { CheckoutPaymentLogos, usePreloadCheckoutPaymentLogos } from "@/components/checkout-payment-logos";
import { CarMakeLogo } from "@/components/car-make-logo";
import { PokGuestCheckout } from "@/components/pok-guest-checkout";
import { VinDecodeRecheckHint } from "@/components/vin-decode-recheck-hint";
import { VinPendingDoubleCheckHint } from "@/components/vin-pending-double-check-hint";
import { useVinLookupDisabledForUser } from "@/hooks/use-site-public-flags";
import { useTheme } from "@/components/theme-provider";
import { isPaypalHiddenForCheckout } from "@/lib/payment-method-policy";
import { preconnectPokHosts } from "@/lib/pok-preconnect";

function isPaypalUserAbort(err: unknown): boolean {
  const msg =
    typeof err === "string"
      ? err
      : err instanceof Error
        ? err.message
        : typeof (err as { message?: string }).message === "string"
          ? (err as { message: string }).message
          : String(err);
  return /popup close|window closed|can not open popup|cancel|detected pop-?up|popup closed|component closed|global_close|zoid_closed|destroyed|user closed/i.test(msg);
}

function paypalHostedFieldStyles(): Record<string, Record<string, string>> {
  const root = getComputedStyle(document.documentElement);
  const fg = root.getPropertyValue("--foreground").trim();
  const font = root.getPropertyValue("font-family").trim() || "inherit";
  return {
    input: {
      "font-size": "14px",
      "font-family": font,
      color: fg ? `hsl(${fg})` : "inherit",
    },
    ".invalid": { color: "hsl(0 84% 60%)" },
  };
}

const CHECKOUT_PANEL =
  "rounded-2xl border border-border/70 bg-card/95 dark:bg-card/80 max-sm:backdrop-blur-none sm:backdrop-blur-sm overflow-hidden shadow-sm shadow-black/[0.04] dark:shadow-black/30 ring-1 ring-black/[0.02] dark:ring-white/[0.05]";
const PREVIEW_ROW =
  "px-5 sm:px-6 py-3 sm:py-3.5 flex items-center justify-between border-b border-border/40 dark:border-white/[0.05] last:border-0";
const PREVIEW_LBL = "text-[13px] font-medium text-foreground/85 dark:text-white/75";
const PREVIEW_ICO = "h-3.5 w-3.5 shrink-0 text-foreground/55 dark:text-white/45";
const PREVIEW_BLUR = "text-[13px] font-semibold tabular-nums text-foreground/80 select-none blur-[3.5px]";

type PaypalHostedFieldsInstance = {
  submit: (opts?: { contingencies?: string[] }) => Promise<{ orderId: string; liabilityShifted?: boolean }>;
  on: (event: string, handler: (evt: unknown) => void) => void;
  teardown?: () => Promise<void> | void;
};

declare global {
  interface Window {
    paypal?: {
      Buttons: (opts: Record<string, unknown>) => { render: (el: string | HTMLElement) => Promise<void>; close: () => void };
      HostedFields?: {
        isEligible: () => boolean;
        render: (opts: {
          createOrder: () => Promise<string>;
          fields: {
            number?: { selector: string; placeholder?: string };
            cvv?: { selector: string; placeholder?: string };
            expirationDate?: { selector: string; placeholder?: string };
          };
          styles?: Record<string, Record<string, string>>;
        }) => Promise<PaypalHostedFieldsInstance>;
      };
    };
  }
}

interface PublicSettings {
  paypalClientId: string | null;
  paypalSandbox: boolean;
  paypalEnableCards: boolean;
  pokEnabled?: boolean;
  pokEnv?: "staging" | "production";
}

interface CouponResult {
  valid: boolean;
  code: string;
  type: "percent" | "flat";
  value: number;
  discountAmount: number;
  finalPrice: number;
  isFree: boolean;
}

interface VinPeek {
  vin: string;
  make: string | null;
  model: string | null;
  year: number | null;
  trim: string | null;
  engine: string | null;
  country: string | null;
  wmi: string;
  decodeSource?: "cache" | "nhtsa" | "local" | "hybrid";
  fromCache: boolean;
  localDecode: boolean;
  dataAvailable?: boolean;
  manualPending?: boolean;
  vinNoAccess?: boolean;
  checkUnavailable?: boolean;
  checkUnavailableCode?: string;
  vehicleTooOld?: boolean;
  alreadyUnlocked?: boolean;
  lookupId?: number | null;
  deliveryInProgress?: boolean;
  pendingFreeCouponPaymentId?: number | null;
}

interface Props {
  params: { lang: string };
}


export default function Checkout({ params }: Props) {
  const { t, language } = useTranslation();
  const { isSignedIn, isLoaded, user, refreshUser } = useAuth();
  const [location, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { resolvedTheme } = useTheme();
  const lightMotion = useLightMotion();
  usePreloadCheckoutPaymentLogos(true);
  const paypalHidden = isPaypalHiddenForCheckout({
    language,
    countryCode: user?.countryCode,
  });

  // Fresh credit balance (admin edits / pack purchases) before showing Pay with credit.
  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    void refreshUser();
  }, [isLoaded, isSignedIn, refreshUser]);

  const LOCKED_ROWS = [
    { icon: Gauge,         labelKey: "mileage_verification", blur: "284,600 km" },
    { icon: AlertTriangle, labelKey: "accident_history",     blur: "2 records" },
    { icon: Users,         labelKey: "previous_owners",      blur: "3 owners" },
    { icon: Car,           labelKey: "report_salvage",       blurKey: "checkout_mock_not_flagged" },
    { icon: ShieldCheck,   labelKey: "theft_records",        blurKey: "checkout_mock_not_reported" },
    { icon: TrendingUp,    labelKey: "market_value",         blur: "€8,400" },
  ];

  const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

  const [vin, setVin] = useState(() => resolveCheckoutPrefillVin() ?? "");
  const [vinError, setVinError] = useState("");
  const [couponCode, setCouponCode] = useState("");
  const [couponResult, setCouponResult] = useState<CouponResult | null>(null);
  const [couponError, setCouponError] = useState("");
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponOpen, setCouponOpen] = useState(false);
  const [paymentStarted, setPaymentStarted] = useState(false);
  const [status, setStatus] = useState<"idle" | "creating" | "paying" | "success" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");
  /** While status===paying: confirm payment vs unlock report (clearer than one spinner). */
  const [payingPhase, setPayingPhase] = useState<"payment" | "report">("payment");
  const [payMethod, setPayMethod] = useState<"paypal" | "card">(paypalHidden ? "card" : "paypal");
  const [hostedFieldsReady, setHostedFieldsReady] = useState(false);
  // "unknown" = SDK not yet checked, "yes" = eligible, "no" = confirmed ineligible
  const [cardEligible, setCardEligible] = useState<"unknown" | "yes" | "no">("unknown");
  const [cardErrors, setCardErrors] = useState<Record<string, string>>({});
  const [pokOrderId, setPokOrderId] = useState<string | null>(null);
  const [pokPaymentId, setPokPaymentId] = useState<number | null>(null);
  const [pokSdkEnv, setPokSdkEnv] = useState<"staging" | "production">("production");
  const pokOrderIdRef = useRef<string | null>(null);
  const pokConfirmingRef = useRef(false);
  const pokResumeAttemptedRef = useRef(false);
  /** Prevents overlapping create-pok-order calls (double-click / Strict Mode). */
  const pokCreatingRef = useRef(false);
  const pokCreateGenRef = useRef(0);
  const paypalContainerRef = useRef<HTMLDivElement>(null);
  const paypalInstanceRef = useRef<ReturnType<NonNullable<typeof window.paypal>["Buttons"]> | null>(null);
  /** Order created on "Proceed" so PayPal can open checkout immediately (async createOrder delays popup → blocked). */
  const pendingPaypalOrderRef = useRef<string | null>(null);
  /** Ignore spurious PayPal onError/onCancel while capture + lookup are running. */
  const paypalFlowPhaseRef = useRef<"idle" | "approving" | "fulfilling" | "done">("idle");
  const paidDeliveryRetryRef = useRef(false);
  const paypalResumeAttemptedRef = useRef(false);
  const checkoutRedirectedRef = useRef<string | null>(null);
  const freeCouponPaymentIdRef = useRef<number | null>(null);
  const checkoutActiveRef = useRef(true);
  const hostedFieldsRef = useRef<PaypalHostedFieldsInstance | null>(null);
  const hostedFieldsCreateOrderRef = useRef<(() => Promise<string>) | null>(null);
  const mountPaypalButtonsRef = useRef<(nvin: string, orderId: string) => Promise<boolean>>(async () => false);
  const submitVinLookupRef = useRef<
    (nvin: string, paypalOrderId?: string, paymentId?: number, attempt?: number) => Promise<boolean>
  >(async () => false);
  const handleCardPaymentRef = useRef<() => Promise<void>>(async () => {});
  const finalizePaidCheckoutRef = useRef<(orderId: string, nvin: string) => Promise<void>>(async () => {});
  const paypalReturnHandledRef = useRef(false);
  /** Blocks PayPal resume / delivery retry until user explicitly starts payment (post-auth landing). */
  const postAuthPrefillLandingRef = useRef(false);
  /** Last PayPal order amount/currency for Meta Purchase if capture omits them. */
  const metaCheckoutBidRef = useRef<{ value: number; currency: string } | null>(null);

  const {
    data: pubSettingsRaw,
    isLoading: pubSettingsLoading,
    isError: pubSettingsError,
    isFetching: pubSettingsFetching,
    dataUpdatedAt: pubSettingsUpdatedAt,
    refetch: refetchPubSettings,
  } = useQuery({
    ...checkoutPublicSettingsQueryOptions(),
  });
  useQueryRecovery(pubSettingsError && !!pubSettingsRaw, pubSettingsFetching, refetchPubSettings);
  const pubSettings = useMemo(
    () => withStickyPaymentGateways(pubSettingsRaw as PublicSettings | undefined) as PublicSettings | undefined,
    [pubSettingsRaw],
  );
  const paymentSettingsHydrated = isPublicPaymentSettingsHydrated(pubSettings, {
    isLoading: pubSettingsLoading,
    dataUpdatedAt: pubSettingsUpdatedAt,
  });
  const showPaymentNotConfiguredBanner = shouldShowPaymentNotConfigured(pubSettings, {
    isLoading: pubSettingsLoading,
    isFetching: pubSettingsFetching,
    isError: pubSettingsError,
    dataUpdatedAt: pubSettingsUpdatedAt,
  });

  // VIN peek — only fires when VIN is exactly 17 chars, has no invalid chars, and user is signed in
  const normalizedVin = vin.trim().toUpperCase();
  const vinHasInvalidChars = /[IOQ]/.test(normalizedVin);
  const vinIsValid = normalizedVin.length === 17 && !vinHasInvalidChars;

  const {
    data: peek,
    isFetching: peekLoading,
    isError: peekError,
  } = useQuery<VinPeek>({
    queryKey: ["/api/vin/peek", normalizedVin],
    queryFn: async () => {
      const r = await fetch(`${basePath}/api/vin/peek/${normalizedVin}`, {
        credentials: "include",
      });
      if (!r.ok) throw new Error("peek_error");
      return r.json() as Promise<VinPeek>;
    },
    enabled: vinIsValid && !!isSignedIn,
    retry: false,
    ...spreadQueryExtras<VinPeek>(VIN_PEEK_QUERY_OPTIONS),
  });

  const peekForVin = peekMatchesVin(peek, normalizedVin) ? peek : undefined;
  const peekStale = !!peek && !peekMatchesVin(peek, normalizedVin);
  const peekLoadingUi = peekLoading || (vinIsValid && !!isSignedIn && peekStale);
  const vinLookupDisabled = useVinLookupDisabledForUser(user?.isAdmin);

  // Meta ViewContent when VIN peek confirms data is available.
  useEffect(() => {
    if (!peekForVin?.dataAvailable || !normalizedVin || normalizedVin.length !== 17) return;
    trackMetaViewContent(normalizedVin);
  }, [peekForVin?.dataAvailable, normalizedVin]);

  // Warm TLS to POK before the user hits Pay — no API calls, no payment-flow change.
  useEffect(() => {
    if (!pubSettings?.pokEnabled) return;
    preconnectPokHosts();
  }, [pubSettings?.pokEnabled]);

  const {
    displayPrice: salePrice,
    basePrice: standardPrice,
    isDiscount,
    catalogDiscountAmount,
    loyaltyDiscountAmount,
    loading: pricingLoading,
    fmtPrice,
    currency,
    currencySymbol,
    loyalty,
  } = useDisplayPrice();
  const subtotalPrice = salePrice ?? 0;
  const finalPrice = couponResult ? couponResult.finalPrice : subtotalPrice;
  const couponDiscountAmount = couponResult?.discountAmount ?? 0;
  const totalSavingsVsList =
    standardPrice != null && finalPrice > 0
      ? Math.max(0, standardPrice - finalPrice)
      : catalogDiscountAmount + loyaltyDiscountAmount;
  /** Prefer server `isFree`; also treat finalPrice 0 so free coupons never take a paid gateway path. */
  const isFreeCoupon = !!(
    couponResult
    && (couponResult.isFree || Number(couponResult.finalPrice) === 0)
  );

  const resetGatewayCheckoutUi = () => {
    clearCheckoutPaymentResumeState();
    setPaymentStarted(false);
    setPokOrderId(null);
    setPokPaymentId(null);
    pendingPaypalOrderRef.current = null;
    paypalFlowPhaseRef.current = "idle";
    paypalInstanceRef.current?.close();
    paypalInstanceRef.current = null;
    if (paypalContainerRef.current) paypalContainerRef.current.innerHTML = "";
  };
  const promoSavePercent =
    isDiscount && standardPrice && standardPrice > 0 && totalSavingsVsList > 0
      ? Math.round((totalSavingsVsList / standardPrice) * 100)
      : 0;

  // Redirect to sign-up if not authenticated (wait until auth has loaded).
  // Full-page assign keeps ?vin= (+ UTMs) in the address bar — more reliable than SPA navigate.
  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      const stored = vin ? persistVinForCheckout(vin) : resolveCheckoutPrefillVin();
      assignGuestVinAuth(language, stored);
    }
  }, [isLoaded, isSignedIn, language, vin]);

  useEffect(() => {
    checkoutActiveRef.current = true;
    return () => { checkoutActiveRef.current = false; };
  }, []);

  // After sign-up/sign-in with a pending VIN: prefill only — never auto-open payment.
  useLayoutEffect(() => {
    if (!consumeCheckoutPrefillOnly()) return;
    postAuthPrefillLandingRef.current = true;
    clearCheckoutPaymentResumeState();
    setPaymentStarted(false);
    setStatus("idle");
    setErrorMsg("");
    pendingPaypalOrderRef.current = null;
    paypalFlowPhaseRef.current = "idle";
    paidDeliveryRetryRef.current = false;
    paypalResumeAttemptedRef.current = false;
    freeCouponPaymentIdRef.current = null;
    checkoutRedirectedRef.current = null;
    paypalInstanceRef.current?.close();
    paypalInstanceRef.current = null;
    if (paypalContainerRef.current) paypalContainerRef.current.innerHTML = "";
  }, []);

  // Reset payment state when the VIN actually changes (skip initial mount — avoids wiping an in-flight create).
  const prevNormalizedVinRef = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevNormalizedVinRef.current;
    prevNormalizedVinRef.current = normalizedVin;
    if (prev === null || prev === normalizedVin) return;
    pokCreatingRef.current = false;
    pokCreateGenRef.current += 1;
    pokOrderIdRef.current = null;
    pokResumeAttemptedRef.current = false;
    pokConfirmingRef.current = false;
    setPaymentStarted(false);
    setStatus("idle");
    setErrorMsg("");
    setPokOrderId(null);
    setPokPaymentId(null);
    pendingPaypalOrderRef.current = null;
    paypalFlowPhaseRef.current = "idle";
    paidDeliveryRetryRef.current = false;
    paypalResumeAttemptedRef.current = false;
    paypalReturnHandledRef.current = false;
    checkoutRedirectedRef.current = null;
    freeCouponPaymentIdRef.current = null;
    clearCheckoutPaymentResumeState();
    clearPokCheckoutSession();
    paypalInstanceRef.current?.close();
    paypalInstanceRef.current = null;
    if (paypalContainerRef.current) paypalContainerRef.current.innerHTML = "";
  }, [normalizedVin]);

  // Surface invalid-character error as soon as the user reaches 17 chars
  useEffect(() => {
    if (normalizedVin.length === 17 && vinHasInvalidChars) {
      setVinError(t("vin_error_invalid_chars"));
    }
  }, [normalizedVin, vinHasInvalidChars]);

  // While paid delivery runs, refresh peek so we can redirect once the VIN unlocks.
  // Do NOT invalidate during "creating" — that races paymentAllowed and can unmount the POK form
  // right after create-pok-order succeeds (looks like "Failed to create payment").
  useEffect(() => {
    if (status !== "paying") return;
    if (!vinIsValid || !isSignedIn) return;
    const refreshPeek = () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/vin/peek", normalizedVin] });
    };
    refreshPeek();
    const timer = setInterval(refreshPeek, 5000);
    return () => clearInterval(timer);
  }, [status, vinIsValid, isSignedIn, normalizedVin, queryClient]);

  // Redirect to existing report if VIN already unlocked
  useEffect(() => {
    if (peekForVin?.alreadyUnlocked && peekForVin.lookupId && normalizedVin.length === 17) {
      goToVinReport(normalizedVin, peekForVin.lookupId, { refreshClientArea: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- redirect once when peek resolves
  }, [peekForVin?.alreadyUnlocked, peekForVin?.lookupId, normalizedVin]);

  // Inject PayPal SDK once we have the client ID; include hosted-fields component when cards enabled.
  // Card-only locales/countries skip Buttons entirely; Hosted Fields SDK still loads when POK is off.
  useEffect(() => {
    if (!pubSettings?.paypalClientId) return;
    if (paypalHidden && pubSettings.pokEnabled) return;
    const enableCards = pubSettings.paypalEnableCards ?? false;
    const components = paypalHidden
      ? (enableCards ? "hosted-fields" : null)
      : (enableCards ? "buttons,hosted-fields" : "buttons");
    if (!components) return;
    const existing = document.getElementById("paypal-sdk");
    if (existing) {
      const src = existing.getAttribute("src") ?? "";
      const needsReload = enableCards && !src.includes("hosted-fields");
      if (!needsReload) return;
      existing.remove();
    }
    const script = document.createElement("script");
    script.id = "paypal-sdk";
    script.src = `https://www.paypal.com/sdk/js?client-id=${pubSettings.paypalClientId}&currency=${currency}&intent=capture&components=${components}`;
    script.async = true;
    document.body.appendChild(script);
    return () => { document.getElementById("paypal-sdk")?.remove(); };
  }, [pubSettings?.paypalClientId, pubSettings?.paypalEnableCards, pubSettings?.pokEnabled, currency, paypalHidden]);

  // Post-SDK probe: check HostedFields eligibility after SDK loads, independently of tab.
  // Only sets "no" for confirmed isEligible() === false; SDK load timeout leaves state "unknown"
  // so a subsequent card-tab activation can retry without a permanent lockout.
  useEffect(() => {
    if (!pubSettings?.paypalEnableCards || !pubSettings?.paypalClientId) return;
    if (pubSettings.pokEnabled) return;
    if (cardEligible !== "unknown") return; // already determined, no need to re-probe

    let cancelled = false;
    const probe = async () => {
      let attempts = 0;
      while (!window.paypal?.HostedFields && attempts < 50) {
        if (cancelled) return;
        await new Promise(r => setTimeout(r, 200));
        attempts++;
      }
      if (cancelled) return;
      // SDK timed out loading — transient issue, leave state as "unknown" so user can retry
      if (!window.paypal?.HostedFields) return;
      // Confirmed by SDK
      setCardEligible(window.paypal.HostedFields.isEligible() ? "yes" : "no");
    };
    probe();
    return () => { cancelled = true; };
  }, [pubSettings?.paypalEnableCards, pubSettings?.paypalClientId, pubSettings?.pokEnabled, cardEligible]);

  // Card-only UI (German language or DE/AT/IT/GR/FR/MK profile): never surface PayPal.
  useEffect(() => {
    if (!paypalHidden) return;
    setPayMethod("card");
  }, [paypalHidden]);

  // Auto-switch back to PayPal when confirmed ineligible (unless POK cards are available)
  useEffect(() => {
    if (paypalHidden) return;
    if (cardEligible === "no" && !pubSettings?.pokEnabled) {
      setPayMethod("paypal");
    }
  }, [cardEligible, pubSettings?.pokEnabled, paypalHidden]);

  // Initialize PayPal Hosted Fields when card tab is active (skipped when POK is configured)
  useEffect(() => {
    if (payMethod !== "card") {
      hostedFieldsRef.current = null;
      setHostedFieldsReady(false);
      // Do not touch cardEligible here — eligibility is session-level state managed by the
      // post-SDK probe above. Only "no" is permanent (confirmed by isEligible()); "unknown"
      // allows retry after a transient SDK load failure.
      setCardErrors({});
      return;
    }
    if (pubSettings?.pokEnabled) return;
    if (!pubSettings?.paypalEnableCards || !pubSettings.paypalClientId) return;

    let cancelled = false;
    const init = async () => {
      let attempts = 0;
      while (!window.paypal?.HostedFields && attempts < 50) {
        if (cancelled) return;
        await new Promise(r => setTimeout(r, 200));
        attempts++;
      }
      if (cancelled) return;
      // SDK still not loaded — transient, bail without marking ineligible
      if (!window.paypal?.HostedFields) { setHostedFieldsReady(false); return; }
      // Confirmed ineligible by SDK — mark permanently for this session
      if (!window.paypal.HostedFields.isEligible()) { setCardEligible("no"); return; }
      try {
        const instance = await window.paypal.HostedFields.render({
          createOrder: async () => {
            const fn = hostedFieldsCreateOrderRef.current;
            if (!fn) throw new Error("No order function");
            return fn();
          },
          fields: {
            number: { selector: "#hf-card-number", placeholder: "4111 1111 1111 1111" },
            cvv: { selector: "#hf-cvv", placeholder: "···" },
            expirationDate: { selector: "#hf-expiry", placeholder: "MM/YYYY" },
          },
          styles: paypalHostedFieldStyles(),
        });
        if (cancelled) return;
        hostedFieldsRef.current = instance;
        setHostedFieldsReady(true);
        instance.on("validityChange", (evt) => {
          const e = evt as { emittedBy?: string; fields?: Record<string, { isPotentiallyValid: boolean }> };
          const field = e.emittedBy;
          if (!field || !e.fields) return;
          if (!e.fields[field]?.isPotentiallyValid) {
            setCardErrors(prev => ({ ...prev, [field]: t("checkout_card_invalid_field") }));
          } else {
            setCardErrors(prev => { const n = { ...prev }; delete n[field]; return n; });
          }
        });
      } catch {
        // Render failure is transient (e.g. DOM not ready) — don't mark ineligible
        if (!cancelled) setHostedFieldsReady(false);
      }
    };
    init();
    return () => {
      cancelled = true;
      void hostedFieldsRef.current?.teardown?.();
      hostedFieldsRef.current = null;
    };
  }, [payMethod, pubSettings?.paypalEnableCards, pubSettings?.paypalClientId, pubSettings?.pokEnabled, resolvedTheme, t]);

  const validateVin = () => {
    const v = vin.trim().toUpperCase();
    if (!v) { setVinError(t("vin_error_required")); return null; }
    if (v.length !== 17) { setVinError(t("vin_error_length")); return null; }
    if (/[IOQ]/.test(v)) { setVinError(t("vin_error_invalid_chars")); return null; }
    setVinError("");
    return v;
  };

  const goToVinReport = (reportVin: string, lookupId?: number, opts?: { refreshClientArea?: boolean }) => {
    const target = normalizeCheckoutVin(reportVin);
    if (checkoutRedirectedRef.current === target) return;
    checkoutRedirectedRef.current = target;
    sessionStorage.removeItem(PENDING_VIN_KEY);
    sessionStorage.removeItem(CHECKOUT_VIN_KEY);
    // Clear any stale 404 from a prior visit to this VIN route before delivery finished.
    invalidateVinReportCaches(queryClient, target, lookupId);
    // Only refresh dashboard lists once the report is viewable — refreshing while
    // status is still "fulfilling" caches a stale badge until the next refetch.
    if (opts?.refreshClientArea) {
      refreshClientAreaAfterUnlock(queryClient);
    }
    setLocation(`/${language}/vin/${target}`);
  };

  type VinDeliveryProbe = { status?: string; vin?: string };

  const fetchVinDeliveryStatus = async (
    lookupId: number | undefined,
    reportVin: string,
  ): Promise<VinDeliveryProbe | null> => {
    const urls = [
      lookupId != null ? `${basePath}/api/vin/${lookupId}` : null,
      `${basePath}/api/vin/${encodeURIComponent(reportVin)}`,
    ].filter((url): url is string => Boolean(url));

    for (const url of urls) {
      try {
        const r = await fetch(url, { credentials: "include" });
        if (!r.ok) continue;
        return await r.json() as VinDeliveryProbe;
      } catch {
        // try next probe URL
      }
    }
    return null;
  };

  const isDeliverableVinStatus = (deliveryStatus?: string) =>
    deliveryStatus === "complete" || deliveryStatus === "pending_manual";

  const isStillRetrievingVinStatus = (deliveryStatus?: string) =>
    deliveryStatus === "fulfilling";

  const completeCheckoutDelivery = (reportVin: string, lookupId?: number) => {
    setStatus("success");
    paypalFlowPhaseRef.current = "done";
    freeCouponPaymentIdRef.current = null;
    clearCheckoutPaymentResumeState();
    clearPokCheckoutSession();
    goToVinReport(reportVin, lookupId, { refreshClientArea: true });
  };

  const redirectToFulfillingReport = (reportVin: string, lookupId?: number) => {
    setStatus("success");
    paypalFlowPhaseRef.current = "fulfilling";
    clearCheckoutPaymentResumeState();
    goToVinReport(reportVin, lookupId, { refreshClientArea: false });
  };

  const deliveryFetchErrorMsg = () =>
    isFreeCoupon
      ? t("checkout_error_free_coupon_fetch")
      : t("checkout_error_payment_fetch");

  const tryResumeVinDelivery = async (
    lookupId: number | undefined,
    reportVin: string,
  ): Promise<boolean> => {
    const probe = await fetchVinDeliveryStatus(lookupId, reportVin);
    if (isDeliverableVinStatus(probe?.status)) {
      completeCheckoutDelivery(probe?.vin ?? reportVin, lookupId);
      return true;
    }
    if (isStillRetrievingVinStatus(probe?.status)) {
      redirectToFulfillingReport(probe?.vin ?? reportVin, lookupId);
      return true;
    }
    return false;
  };

  const recoverVinDelivery = async (
    lookupId: number | undefined,
    reportVin: string,
    paymentId?: number,
  ): Promise<boolean> => {
    if (await tryResumeVinDelivery(lookupId, reportVin)) return true;
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 400));
      if (!checkoutActiveRef.current) return false;
      if (await tryResumeVinDelivery(lookupId, reportVin)) return true;
    }
    if (isFreeCoupon && paymentId) {
      try {
        const resp = await fetch(`${basePath}/api/vin/lookup`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ vin: reportVin, paymentId }),
        });
        const data = await resp.json() as {
          id?: number;
          vin?: string;
          status?: string;
          fulfilling?: boolean;
        };
        if ((resp.status === 202 || data.status === "fulfilling" || data.fulfilling) && data.id) {
          for (let poll = 0; poll < 30; poll++) {
            if (!checkoutActiveRef.current) return false;
            if (poll > 0) await new Promise((r) => setTimeout(r, 1000));
            if (await tryResumeVinDelivery(data.id, reportVin)) return true;
          }
          if (await tryResumeVinDelivery(data.id, reportVin)) return true;
        } else if (resp.ok && data.id) {
          completeCheckoutDelivery(data.vin ?? reportVin, data.id);
          return true;
        }
      } catch {
        // fall through to failure
      }
    }
    return false;
  };

  const failVinDelivery = async (
    lookupId: number | undefined,
    reportVin: string,
    paymentId: number | undefined,
    message: string,
  ): Promise<boolean> => {
    if (await recoverVinDelivery(lookupId, reportVin, paymentId)) return true;
    setErrorMsg(message);
    setStatus("error");
    return false;
  };

  const handleUnlockVinForEdit = () => {
    setPaymentStarted(false);
    clearCheckoutPaymentResumeState();
    paypalInstanceRef.current?.close();
    paypalInstanceRef.current = null;
    if (paypalContainerRef.current) paypalContainerRef.current.innerHTML = "";
    setStatus("idle");
    setErrorMsg("");
  };

  const handleVinInputChange = (raw: string) => {
    if (paymentStarted && !isFreeCoupon) return;
    const next = raw.replace(/\s/g, "").toUpperCase();
    setVin(next);
    setVinError("");
    if (next) {
      sessionStorage.setItem(CHECKOUT_VIN_KEY, next);
    } else {
      sessionStorage.removeItem(CHECKOUT_VIN_KEY);
      sessionStorage.removeItem(PENDING_VIN_KEY);
    }
    // Drop ?vin= so URL sync does not overwrite manual edits
    const params = new URLSearchParams(window.location.search);
    if (params.has("vin")) {
      params.delete("vin");
      const qs = params.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
    }
  };

  // Apply ?vin= / stored referral VIN whenever the route location changes.
  // Wouter's `location` omits the query string, so always read window.location.search.
  useLayoutEffect(() => {
    const resolved = resolveCheckoutPrefillVin(window.location.search);
    if (!resolved) return;
    setVin((prev) => (prev === resolved ? prev : resolved));
  }, [location]);

  const handleApplyCoupon = async () => {
    if (!couponCode.trim()) return;
    setCouponLoading(true);
    setCouponError("");
    setCouponResult(null);
    // Always clear any in-progress PayPal/POK session before applying a new price.
    resetGatewayCheckoutUi();
    setStatus("idle");
    setErrorMsg("");
    try {
      const resp = await fetch(`${basePath}/api/payments/validate-coupon`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ code: couponCode.trim().toUpperCase() }),
      });
      const data = await resp.json() as CouponResult & { error?: string };
      if (!resp.ok || data.error) { setCouponError(translateCouponError(t, data.error)); return; }
      if (data.isFree || data.finalPrice === 0) {
        paypalResumeAttemptedRef.current = true;
      }
      setCouponResult({
        ...data,
        code: String(data.code ?? couponCode).trim().toUpperCase(),
        finalPrice: Number(data.finalPrice),
        discountAmount: Number(data.discountAmount) || 0,
        value: Number(data.value),
        isFree: !!(data.isFree || Number(data.finalPrice) === 0),
      });
    } catch {
      setCouponError(t("checkout_error_coupon_failed"));
    } finally {
      setCouponLoading(false);
    }
  };

  const handleRemoveCoupon = () => {
    setCouponResult(null);
    setCouponCode("");
    setCouponError("");
    setStatus("idle");
    setErrorMsg("");
    resetGatewayCheckoutUi();
  };

  const createOrder = async (nvin: string): Promise<string | null> => {
    setStatus("creating");
    setErrorMsg("");
    try {
      const resp = await fetch(`${basePath}/api/payments/create-paypal-order`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          vin: nvin,
          couponCode: String(couponResult?.code ?? couponCode ?? "").trim().toUpperCase() || undefined,
          attribution: getCheckoutAttribution(),
        }),
      });
      const data = await resp.json() as {
        orderId?: string; free?: boolean; paymentId?: number; error?: string; code?: string; alreadyUnlocked?: boolean;
        lookupId?: number | null; finalPrice?: number;
      };
      if (resp.status === 409 || data.code === "ALREADY_UNLOCKED") {
        goToVinReport(nvin, data.lookupId ?? undefined, { refreshClientArea: true });
        return null;
      }
      if (data.code === "VIN_NO_DATA") {
        setErrorMsg(t("vin_not_in_db"));
        setStatus("error");
        return null;
      }
      if (data.code === "VIN_CHECK_UNAVAILABLE") {
        setErrorMsg(t("checkout_check_unavailable_desc"));
        setStatus("error");
        return null;
      }
      if (!resp.ok || data.error) {
        setErrorMsg(translateClientError(t, data.code, data.error));
        setStatus("error");
        return null;
      }
      if (data.free && data.paymentId) {
        freeCouponPaymentIdRef.current = data.paymentId;
        await submitVinLookup(nvin, undefined, data.paymentId);
        return null;
      }
      if (data.orderId) {
        const orderValue = Number(data.finalPrice ?? finalPrice);
        metaCheckoutBidRef.current = {
          value: Number.isFinite(orderValue) ? orderValue : finalPrice,
          currency,
        };
        trackMetaInitiateCheckout({
          value: metaCheckoutBidRef.current.value,
          currency,
          vin: nvin,
          orderOrSessionId: data.orderId,
          paymentMethod: "paypal",
        });
      }
      return data.orderId ?? null;
    } catch {
      setErrorMsg(t("checkout_error_payment_create"));
      setStatus("error");
      return null;
    }
  };

  const submitVinLookup = async (
    nvin: string,
    paypalOrderId?: string,
    paymentId?: number,
    attempt = 0,
  ): Promise<boolean> => {
    setStatus("paying");
    setPayingPhase("report");
    setErrorMsg("");
    try {
      const resp = await fetch(`${basePath}/api/vin/lookup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          vin: nvin,
          ...(paypalOrderId ? { paypalOrderId } : {}),
          ...(paymentId ? { paymentId } : {}),
        }),
      });
      const data = await resp.json() as {
        id?: number;
        vin?: string;
        status?: string;
        fulfilling?: boolean;
        error?: string;
        code?: string;
      };

      if ((resp.status === 202 || data.status === "fulfilling" || data.fulfilling) && data.id) {
        paypalFlowPhaseRef.current = "fulfilling";
        const maxAttempts = 120;
        for (let poll = 0; poll < maxAttempts; poll++) {
          if (!checkoutActiveRef.current) return false;
          if (poll > 0) await new Promise((r) => setTimeout(r, 1000));
          try {
            const pollResp = await fetch(`${basePath}/api/vin/${data.id}`, { credentials: "include" });
            if (!checkoutActiveRef.current) return false;
            if (!pollResp.ok) continue;
            const pollData = await pollResp.json() as { status?: string; vin?: string; error?: string; code?: string };
            if (pollData.status === "complete" || pollData.status === "pending_manual") {
              completeCheckoutDelivery(pollData.vin ?? nvin, data.id);
              return true;
            }
            if (pollData.status === "fulfilling") {
              // Instant handoff: report page shows retrieving UI (not "not in database").
              redirectToFulfillingReport(pollData.vin ?? nvin, data.id);
              return true;
            }
            if (pollData.status === "error") {
              return failVinDelivery(
                data.id,
                nvin,
                paymentId,
                translateClientError(t, pollData.code, pollData.error),
              );
            }
          } catch {
            // transient poll failure — keep trying
          }
        }
        return failVinDelivery(data.id, nvin, paymentId, deliveryFetchErrorMsg());
      }

      if (resp.ok && data.id) {
        completeCheckoutDelivery(data.vin ?? nvin, data.id);
        return true;
      }

      if (attempt === 0 && paypalOrderId) {
        return submitVinLookup(nvin, undefined, paymentId, 1);
      }
      if (attempt === 1 && paypalOrderId) {
        const capResp = await fetch(`${basePath}/api/payments/capture-paypal-order`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ orderId: paypalOrderId }),
        });
        const capData = await capResp.json() as { success?: boolean; paymentId?: number };
        if (capResp.ok && capData.success) {
          return submitVinLookup(nvin, paypalOrderId, capData.paymentId, 2);
        }
      }

      setErrorMsg(translateClientError(t, data.code, data.error));
      setStatus("error");
      return false;
    } catch {
      if (attempt === 0) {
        return submitVinLookup(nvin, undefined, paymentId, 1);
      }
      if (await recoverVinDelivery(undefined, nvin, paymentId)) return true;
      return failVinDelivery(undefined, nvin, paymentId, deliveryFetchErrorMsg());
    }
  };

  submitVinLookupRef.current = submitVinLookup;

  const finalizePaidCheckout = useCallback(async (orderId: string, nvin: string) => {
    if (paypalFlowPhaseRef.current === "approving" || paypalFlowPhaseRef.current === "fulfilling" || paypalFlowPhaseRef.current === "done") {
      return;
    }
    if (!checkoutActiveRef.current) return;
    paypalFlowPhaseRef.current = "approving";
    setPaymentStarted(true);
    setStatus("paying");
    setPayingPhase("payment");
    setErrorMsg("");
    try {
      const resp = await fetch(`${basePath}/api/payments/capture-paypal-order`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ orderId }),
      });
      if (!checkoutActiveRef.current) return;
      const result = await resp.json() as {
        success?: boolean;
        error?: string;
        code?: string;
        vin?: string;
        paymentId?: number;
        amount?: number;
        currency?: string;
      };
      if (!resp.ok || !result.success) {
        if (result.code === "PAYMENT_NOT_COMPLETED") {
          if (user?.id) markPaypalCheckoutAwaitingApproval(orderId, nvin, user.id);
          paypalFlowPhaseRef.current = "idle";
          setStatus("idle");
          setErrorMsg("");
          await mountPaypalButtonsRef.current(nvin, orderId);
          return;
        }
        if (resp.status === 404 || result.code === "PAYMENT_NOT_FOUND") {
          clearCheckoutPaymentResumeState();
          setPaymentStarted(false);
          setErrorMsg(t("checkout_error_payment_create"));
        } else {
          setErrorMsg(translateClientError(t, result.code, result.error));
        }
        setStatus("error");
        paypalFlowPhaseRef.current = "idle";
        return;
      }
      const purchaseValue = Number(result.amount ?? metaCheckoutBidRef.current?.value ?? finalPrice);
      const purchaseCurrency = (result.currency ?? metaCheckoutBidRef.current?.currency ?? currency).toUpperCase();
      if (Number.isFinite(purchaseValue) && purchaseValue > 0 && purchaseCurrency) {
        trackMetaPurchase({
          orderId,
          value: purchaseValue,
          currency: purchaseCurrency,
          vin: result.vin ?? nvin,
          paymentMethod: "paypal",
        });
        // Google Ads purchase — only after PayPal capture confirmed by server.
        trackGoogleAdsPurchase({
          transactionId: orderId,
          value: purchaseValue,
          currency: purchaseCurrency,
        });
      }
      paypalFlowPhaseRef.current = "fulfilling";
      const delivered = await submitVinLookupRef.current(result.vin ?? nvin, orderId, result.paymentId);
      if (!delivered) {
        paypalFlowPhaseRef.current = "idle";
      }
    } catch {
      if (!checkoutActiveRef.current) return;
      setErrorMsg(t("checkout_error_capture"));
      setStatus("error");
      paypalFlowPhaseRef.current = "idle";
    }
  }, [t, finalPrice, currency]);

  const mountPaypalButtons = useCallback(async (nvin: string, orderId: string): Promise<boolean> => {
    if (!checkoutActiveRef.current) return false;
    if (!pubSettings?.paypalClientId) {
      // Incomplete OAuth seed — resume effect will retry once API settings hydrate.
      if (!isPublicPaymentSettingsHydrated(pubSettings, {
        isLoading: pubSettingsLoading,
        dataUpdatedAt: pubSettingsUpdatedAt,
      })) {
        return false;
      }
      setErrorMsg(t("checkout_error_payment_create"));
      setStatus("error");
      setPaymentStarted(false);
      return false;
    }
    let attempts = 0;
    while (!window.paypal && attempts < 30) {
      if (!checkoutActiveRef.current) return false;
      await new Promise((r) => setTimeout(r, 200));
      attempts++;
    }
    if (!window.paypal) {
      setErrorMsg(t("checkout_error_paypal_load"));
      setStatus("error");
      setPaymentStarted(false);
      return false;
    }
    if (!paypalContainerRef.current) {
      setStatus("idle");
      setPaymentStarted(false);
      return false;
    }

    setPaymentStarted(true);
    setStatus("idle");
    setErrorMsg("");
    paypalFlowPhaseRef.current = "idle";
    paypalInstanceRef.current?.close();
    paypalInstanceRef.current = null;
    pendingPaypalOrderRef.current = orderId;

    const buttons = window.paypal.Buttons({
      style: {
        layout: "vertical",
        color: resolvedTheme === "dark" ? "white" : "blue",
        shape: "rect",
        label: "pay",
        height: 48,
      },
      createOrder: () => {
        const id = pendingPaypalOrderRef.current;
        if (!id) throw new Error("Order not ready");
        return id;
      },
      onApprove: async (data: { orderID: string }) => {
        if (user?.id) markPaypalCheckoutCapturePending(data.orderID, nvin, user.id);
        pendingPaypalOrderRef.current = null;
        await finalizePaidCheckoutRef.current(data.orderID, nvin);
      },
      onError: (err: unknown) => {
        pendingPaypalOrderRef.current = null;
        if (paypalFlowPhaseRef.current !== "idle") {
          return;
        }
        if (isPaypalUserAbort(err)) {
          setStatus("idle");
          setPaymentStarted(false);
          clearCheckoutPaymentResumeState();
          paypalInstanceRef.current?.close();
          paypalInstanceRef.current = null;
          if (paypalContainerRef.current) paypalContainerRef.current.innerHTML = "";
          return;
        }
        setErrorMsg(t("checkout_error_payment_failed"));
        setStatus("error");
      },
      onCancel: () => {
        pendingPaypalOrderRef.current = null;
        if (paypalFlowPhaseRef.current !== "idle") {
          return;
        }
        setStatus("idle");
        setPaymentStarted(false);
        clearCheckoutPaymentResumeState();
        paypalInstanceRef.current?.close();
        paypalInstanceRef.current = null;
        if (paypalContainerRef.current) paypalContainerRef.current.innerHTML = "";
      },
    });
    paypalInstanceRef.current = buttons;
    try {
      paypalContainerRef.current.innerHTML = "";
      await buttons.render(paypalContainerRef.current);
      paypalContainerRef.current.scrollIntoView({ block: "nearest", behavior: "smooth" });
      return true;
    } catch {
      pendingPaypalOrderRef.current = null;
      setPaymentStarted(false);
      setErrorMsg(t("checkout_error_paypal_load"));
      setStatus("error");
      return false;
    }
  }, [pubSettings?.paypalClientId, pubSettingsLoading, pubSettingsUpdatedAt, resolvedTheme, t]);

  useLayoutEffect(() => {
    mountPaypalButtonsRef.current = mountPaypalButtons;
    finalizePaidCheckoutRef.current = finalizePaidCheckout;
  }, [mountPaypalButtons, finalizePaidCheckout]);

  // Paid or free-coupon delivery still in flight — retry lookup without charging again.
  useEffect(() => {
    if (postAuthPrefillLandingRef.current) return;
    if (normalizedVin.length !== 17) return;
    const pendingFreePaymentId =
      peekForVin?.pendingFreeCouponPaymentId ?? freeCouponPaymentIdRef.current ?? undefined;
    const paidNeedsDelivery = !!(peekForVin?.alreadyUnlocked && !peekForVin.lookupId);
    const freeNeedsDelivery = !!(
      (peekForVin?.deliveryInProgress || pendingFreePaymentId)
      && pendingFreePaymentId
      && !peekForVin?.lookupId
    );
    if (!paidNeedsDelivery && !freeNeedsDelivery) return;
    if (paidDeliveryRetryRef.current) return;
    if (paypalFlowPhaseRef.current !== "idle" || status === "paying" || status === "creating") return;
    paidDeliveryRetryRef.current = true;
    void submitVinLookup(
      normalizedVin,
      undefined,
      freeNeedsDelivery ? pendingFreePaymentId : undefined,
    ).then((ok) => {
      if (!ok) paidDeliveryRetryRef.current = false;
    });
  }, [
    peekForVin?.alreadyUnlocked,
    peekForVin?.lookupId,
    peekForVin?.deliveryInProgress,
    peekForVin?.pendingFreeCouponPaymentId,
    normalizedVin,
    status,
  ]);

  // Resume PayPal after refresh: re-show buttons if still awaiting approval, or retry capture if approved.
  // Card-only UI still completes capture for an already-approved order (never drop a paid session).
  useEffect(() => {
    if (postAuthPrefillLandingRef.current) return;
    if (!isLoaded || !isSignedIn || !vinIsValid || peekLoadingUi) return;
    if (!pubSettings?.paypalClientId || pubSettingsLoading) return;
    if (paypalResumeAttemptedRef.current) return;
    // Never remount PayPal over a free coupon — that races and shows "Payment failed".
    if (isFreeCoupon) return;
    if (!!pokOrderId || status === "creating" || pokCreatingRef.current) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("token")) return;

    const session = readPaypalCheckoutSession(user?.id);
    if (!session) return;
    if (session.vin !== normalizedVin) return;
    if (peekForVin?.alreadyUnlocked && peekForVin.lookupId) return;

    const captureResume = shouldResumePaypalCapture(session);
    if (captureResume) {
      paypalResumeAttemptedRef.current = true;
      pendingPaypalOrderRef.current = session.orderId;
      setPaymentStarted(true);
      void finalizePaidCheckout(session.orderId, normalizedVin);
      return;
    }

    // Do not remount Buttons under card-only UI or while card/POK is selected.
    if (paypalHidden || payMethod === "card") return;
    const peekPayable =
      !vinLookupDisabled
      && peekForVin?.dataAvailable === true
      && !peekForVin?.checkUnavailable
      && !(peekForVin?.vehicleTooOld === true || isVehicleTooOldForLookup(peekForVin?.year));
    if (!peekPayable) return;

    paypalResumeAttemptedRef.current = true;
    pendingPaypalOrderRef.current = session.orderId;

    void mountPaypalButtons(normalizedVin, session.orderId).then((mounted) => {
      if (!mounted) paypalResumeAttemptedRef.current = false;
    });
  }, [
    isLoaded,
    isSignedIn,
    vinIsValid,
    peekLoadingUi,
    normalizedVin,
    peekForVin?.alreadyUnlocked,
    peekForVin?.lookupId,
    peekForVin?.dataAvailable,
    peekForVin?.checkUnavailable,
    peekForVin?.vehicleTooOld,
    peekForVin?.year,
    pubSettings?.paypalClientId,
    pubSettingsLoading,
    vinLookupDisabled,
    isFreeCoupon,
    payMethod,
    pokOrderId,
    status,
    paypalHidden,
    finalizePaidCheckout,
    mountPaypalButtons,
  ]);

  // PayPal full-page return (?token=ORDER_ID) after mobile/redirect checkout.
  // Always finalize capture even under card-only UI — buyer already approved PayPal.
  useEffect(() => {
    if (!isSignedIn || !vinIsValid) return;
    if (paypalReturnHandledRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const token = params.get("token")?.toUpperCase() ?? "";
    if (!/^[A-Z0-9]{8,20}$/.test(token)) return;

    paypalReturnHandledRef.current = true;
    paypalResumeAttemptedRef.current = true;

    const clean = new URL(window.location.href);
    clean.searchParams.delete("token");
    clean.searchParams.delete("PayerID");
    window.history.replaceState({}, "", clean.pathname + clean.search);

    setPaymentStarted(true);
    if (user?.id) markPaypalCheckoutCapturePending(token, normalizedVin, user.id);
    void finalizePaidCheckout(token, normalizedVin);
  }, [isSignedIn, vinIsValid, normalizedVin, finalizePaidCheckout]);

  const creditBalance = user?.creditBalance ?? 0;
  const canPayWithCredits = creditBalance >= 1 && !isFreeCoupon;

  const handlePayWithCredits = async () => {
    if (!vinIsValid || !canPayWithCredits) return;
    setStatus("paying");
    setErrorMsg("");
    try {
      const resp = await fetch(`${basePath}/api/payments/redeem-credit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ vin: normalizedVin }),
      });
      const data = await resp.json() as {
        paymentId?: number;
        creditBalance?: number;
        error?: string;
        code?: string;
        alreadyUnlocked?: boolean;
        lookupId?: number | null;
      };
      if (resp.status === 409 || data.code === "ALREADY_UNLOCKED") {
        goToVinReport(normalizedVin, data.lookupId ?? undefined, { refreshClientArea: true });
        return;
      }
      if (data.code === "VIN_NO_DATA") {
        setErrorMsg(t("vin_not_in_db"));
        setStatus("error");
        return;
      }
      if (data.code === "INSUFFICIENT_CREDITS") {
        setErrorMsg(t("checkout_insufficient_credits"));
        setStatus("error");
        void refreshUser();
        return;
      }
      if (!resp.ok || !data.paymentId) {
        setErrorMsg(translateClientError(t, data.code, data.error) || t("checkout_error_payment_create"));
        setStatus("error");
        return;
      }
      void refreshUser();
      await submitVinLookupRef.current(normalizedVin, undefined, data.paymentId);
    } catch {
      setErrorMsg(t("checkout_error_payment_create"));
      setStatus("error");
    }
  };

  const handleProceedToPayment = async () => {
    postAuthPrefillLandingRef.current = false;
    const nvin = validateVin();
    if (!nvin) return;
    if (isFreeCoupon) { await createOrder(nvin); return; }
    // Card-only UI: never start PayPal Buttons — jump straight into POK card create.
    if (paypalHidden) {
      setPayMethod("card");
      await handleCardPaymentRef.current();
      return;
    }
    // OAuth-only public-settings seed has no paypalClientId yet — wait, don't alarm.
    if (!pubSettings?.paypalClientId) {
      if (!paymentSettingsHydrated) return;
      // PayPal missing but POK live (common on card-only locales) — use card, don't scare the buyer.
      if (pubSettings?.pokEnabled) {
        setPayMethod("card");
        await handleCardPaymentRef.current();
        return;
      }
      setErrorMsg(t("checkout_error_payment_create"));
      setStatus("error");
      setPaymentStarted(false);
      return;
    }

    const orderId = await createOrder(nvin);
    if (!orderId) {
      setPaymentStarted(false);
      return;
    }
    if (user?.id) markPaypalCheckoutAwaitingApproval(orderId, nvin, user.id);
    await mountPaypalButtons(nvin, orderId);
  };

  const handleCardPayment = async () => {
    postAuthPrefillLandingRef.current = false;
    const nvin = validateVin();
    if (!nvin) return;

    const appliedCouponCode = String(couponResult?.code ?? couponCode ?? "")
      .trim()
      .toUpperCase() || undefined;

    // POK inline card form — create order then show GuestCheckoutForm.
    // Free coupons also go through create-pok-order (server returns { free, paymentId }).
    // Do NOT divert to create-paypal-order here — that races and can show a false create failure.
    if (pubSettings?.pokEnabled) {
      // Confirm-retry is handled by the Proceed button; never create a second order here.
      {
        const phase = readPokCheckoutSession(user?.id)?.phase;
        if ((pokOrderIdRef.current || pokOrderId) && phase === "confirm") return;
        if ((pokOrderIdRef.current || pokOrderId) && phase === "created") {
          setPaymentStarted(true);
          setStatus("idle");
          setErrorMsg("");
          return;
        }
      }
      if (pokCreatingRef.current) return;
      pokCreatingRef.current = true;
      const gen = ++pokCreateGenRef.current;
      setStatus("creating");
      setErrorMsg("");
      setPaymentStarted(true);
      // Stale PayPal resume must not race card create and paint "Failed to create payment".
      clearCheckoutPaymentResumeState();
      paypalResumeAttemptedRef.current = true;
      try {
        const resp = await fetch(`${basePath}/api/payments/create-pok-order`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            vin: nvin,
            couponCode: appliedCouponCode,
            attribution: getCheckoutAttribution(),
          }),
        });
        let data: {
          orderId?: string;
          paymentId?: number | string;
          free?: boolean;
          alreadyPaid?: boolean;
          error?: string;
          code?: string;
          alreadyUnlocked?: boolean;
          lookupId?: number | null;
          pokEnv?: string;
          finalPrice?: number;
          amount?: number;
          currency?: string;
          vin?: string;
          retryable?: boolean;
        };
        const rawText = await resp.text();
        try {
          data = rawText ? JSON.parse(rawText) as typeof data : {};
        } catch {
          if (gen !== pokCreateGenRef.current) return;
          setErrorMsg(t("checkout_error_payment_create"));
          setStatus("error");
          setPaymentStarted(false);
          return;
        }
        if (gen !== pokCreateGenRef.current) return;
        if (resp.status === 409 || data.code === "ALREADY_UNLOCKED") {
          goToVinReport(nvin, data.lookupId ?? undefined, { refreshClientArea: true });
          return;
        }
        // Prior POK attempt already settled — confirm/deliver; never open a second charge.
        if (data.alreadyPaid && data.orderId) {
          const paidOrderId = data.orderId.trim();
          pokOrderIdRef.current = paidOrderId;
          setPokOrderId(paidOrderId);
          if (user?.id) {
            markPokCheckoutAwaitingConfirm({
              orderId: paidOrderId,
              userId: user.id,
              vin: nvin,
              kind: "vin_report",
            });
          }
          await confirmPokAndDeliver(
            paidOrderId,
            data.vin ?? nvin,
            Number.isFinite(Number(data.paymentId)) ? Number(data.paymentId) : null,
          );
          return;
        }
        // Settled-at-POK confirm blip — keep orderId for Retry, do not create again.
        if (
          data.orderId
          && (data.retryable === true || data.code === "PAYMENT_NOT_COMPLETED" || data.code === "PAYMENT_CONFIRM_FAILED")
          && !resp.ok
        ) {
          const pendingOrderId = data.orderId.trim();
          pokOrderIdRef.current = pendingOrderId;
          setPokOrderId(pendingOrderId);
          if (user?.id) {
            markPokCheckoutAwaitingConfirm({
              orderId: pendingOrderId,
              userId: user.id,
              vin: nvin,
              kind: "vin_report",
            });
          }
          setErrorMsg(translateClientError(t, data.code, data.error) || t("checkout_error_capture"));
          setStatus("error");
          setPaymentStarted(false);
          return;
        }
        const paymentIdRaw = data.paymentId;
        const paymentIdNum =
          typeof paymentIdRaw === "number"
            ? paymentIdRaw
            : typeof paymentIdRaw === "string" && paymentIdRaw.trim() !== ""
              ? Number(paymentIdRaw)
              : NaN;
        // Free coupon: server returns zero-amount payment (no POK charge).
        if (data.free && Number.isFinite(paymentIdNum)) {
          freeCouponPaymentIdRef.current = paymentIdNum;
          setPaymentStarted(false);
          setPokOrderId(null);
          setPokPaymentId(null);
          await submitVinLookup(nvin, undefined, paymentIdNum);
          return;
        }
        if (data.code === "USE_PAYPAL_FREE_PATH" || (resp.status === 400 && /free coupon/i.test(data.error ?? ""))) {
          // Legacy server response — free unlock via PayPal path, then mount buttons.
          setPaymentStarted(false);
          const orderId = await createOrder(nvin);
          if (orderId) {
            if (user?.id) markPaypalCheckoutAwaitingApproval(orderId, nvin, user.id);
            await mountPaypalButtons(nvin, orderId);
          }
          return;
        }
        if (data.code === "VIN_NO_DATA" || data.code === "VIN_CHECK_UNAVAILABLE") {
          setErrorMsg(translateClientError(t, data.code, data.error));
          setStatus("error");
          setPaymentStarted(false);
          return;
        }
        const orderId = typeof data.orderId === "string" ? data.orderId.trim() : "";
        // Mount card fields whenever POK returned an order id — even if paymentId is missing.
        if (orderId) {
          const orderValue = Number(data.finalPrice ?? finalPrice);
          trackMetaInitiateCheckout({
            value: Number.isFinite(orderValue) ? orderValue : finalPrice,
            currency,
            vin: nvin,
            orderOrSessionId: orderId,
            paymentMethod: "pok",
          });
          pokOrderIdRef.current = orderId;
          setPokOrderId(orderId);
          setPokSdkEnv(
            data.pokEnv === "staging" || data.pokEnv === "production"
              ? data.pokEnv
              : (pubSettings?.pokEnv === "staging" ? "staging" : "production"),
          );
          setPokPaymentId(Number.isFinite(paymentIdNum) ? paymentIdNum : null);
          if (user?.id) {
            writePokCheckoutSession({
              orderId,
              userId: user.id,
              vin: nvin,
              kind: "vin_report",
              phase: "created",
            });
          }
          setErrorMsg("");
          setStatus("idle");
          return;
        }
        setErrorMsg(translateClientError(t, data.code, data.error) || t("checkout_error_payment_create"));
        setStatus("error");
        setPaymentStarted(false);
        if (data.code === "POK_NOT_CONFIGURED") void refetchPubSettings();
        return;
      } catch {
        if (gen !== pokCreateGenRef.current) return;
        setErrorMsg(t("checkout_error_payment_create"));
        setStatus("error");
        setPaymentStarted(false);
      } finally {
        if (gen === pokCreateGenRef.current) pokCreatingRef.current = false;
      }
      return;
    }

    // Card selected but POK flag missing — do not fall through to PayPal Hosted Fields
    // on card-only locales (those never load Hosted Fields while POK was expected).
    if (paypalHidden) {
      setErrorMsg(t("checkout_error_payment_create"));
      setStatus("error");
      setPaymentStarted(false);
      void refetchPubSettings();
      return;
    }

    // Free coupon without POK: PayPal zero-amount path.
    if (isFreeCoupon) {
      await createOrder(nvin);
      return;
    }

    if (!hostedFieldsRef.current) {
      setErrorMsg(t("checkout_error_card_not_ready"));
      setStatus("error");
      setPaymentStarted(false);
      return;
    }
    setPaymentStarted(true);
    hostedFieldsCreateOrderRef.current = async () => {
      const resp = await fetch(`${basePath}/api/payments/create-paypal-order`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          vin: nvin,
          couponCode: appliedCouponCode,
          attribution: getCheckoutAttribution(),
        }),
      });
      const data = await resp.json() as {
        orderId?: string; free?: boolean; paymentId?: number; error?: string; code?: string; alreadyUnlocked?: boolean;
        lookupId?: number | null; finalPrice?: number;
      };
      if (resp.status === 409 || data.code === "ALREADY_UNLOCKED") {
        goToVinReport(nvin, data.lookupId ?? undefined, { refreshClientArea: true });
        throw new Error("__redirect__");
      }
      if (data.code === "VIN_NO_DATA" || data.code === "VIN_CHECK_UNAVAILABLE") {
        throw new Error(translateClientError(t, data.code, data.error));
      }
      if (!resp.ok || data.error) throw new Error(data.error ?? "Failed to create order");
      if (data.free && data.paymentId) {
        freeCouponPaymentIdRef.current = data.paymentId;
        await submitVinLookup(nvin, undefined, data.paymentId);
        throw new Error("__free__");
      }
      if (!data.orderId) throw new Error("No order ID returned");
      const orderValue = Number(data.finalPrice ?? finalPrice);
      metaCheckoutBidRef.current = {
        value: Number.isFinite(orderValue) ? orderValue : finalPrice,
        currency,
      };
      trackMetaInitiateCheckout({
        value: metaCheckoutBidRef.current.value,
        currency,
        vin: nvin,
        orderOrSessionId: data.orderId,
        paymentMethod: "paypal",
      });
      return data.orderId;
    };
    setStatus("creating");
    try {
      const payload = await hostedFieldsRef.current.submit({ contingencies: ["SCA_WHEN_REQUIRED"] });
      setStatus("paying");
      const resp = await fetch(`${basePath}/api/payments/capture-paypal-order`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ orderId: payload.orderId }),
      });
      const result = await resp.json() as { success?: boolean; error?: string; code?: string; vin?: string; paymentId?: number };
      if (!resp.ok || !result.success) {
        setErrorMsg(translateClientError(t, result.code, result.error));
        setStatus("error");
        setPaymentStarted(false);
        return;
      }
      paypalFlowPhaseRef.current = "fulfilling";
      await submitVinLookup(result.vin ?? nvin, payload.orderId, result.paymentId);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "";
      if (msg === "__free__" || msg === "__redirect__") return;
      if (msg.toLowerCase().includes("declined") || msg.toLowerCase().includes("card") || msg.toLowerCase().includes("field")) {
        setErrorMsg(t("checkout_error_card_declined"));
      } else {
        setErrorMsg(translateClientError(t, undefined, msg));
      }
      setStatus("error");
      setPaymentStarted(false);
    }
  };
  handleCardPaymentRef.current = handleCardPayment;

  const confirmPokAndDeliver = useCallback(async (orderId: string, nvin: string, paymentIdHint?: number | null) => {
    if (pokConfirmingRef.current) return;
    pokConfirmingRef.current = true;
    setPaymentStarted(true);
    setStatus("paying");
    setPayingPhase("payment");
    setErrorMsg("");
    try {
      const outcome = await confirmPokOrderWithRetry(
        () => fetch(`${basePath}/api/payments/confirm-pok-order`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ orderId }),
        }),
        { shouldContinue: () => checkoutActiveRef.current },
      );
      if (!checkoutActiveRef.current) return;
      if (!outcome.ok) {
        const code = outcome.data.code ?? "";
        const terminal =
          outcome.data.retryable === false
          || code === "PAYMENT_NOT_FOUND"
          || code === "WRONG_PAYMENT_KIND"
          || code === "PAYMENT_AMOUNT_MISMATCH";
        if (terminal) {
          // Wrong account / dead order — clear resume so we never loop Retry forever.
          clearPokCheckoutSession();
          pokOrderIdRef.current = null;
          setPokOrderId(null);
          setPokPaymentId(null);
        }
        // Otherwise keep orderId — payment may already be captured at POK; expose confirm retry.
        setErrorMsg(translateClientError(t, outcome.data.code, outcome.data.error));
        setStatus("error");
        setPaymentStarted(false);
        return;
      }
      const purchaseValue = Number(
        outcome.data.amount ?? metaCheckoutBidRef.current?.value ?? finalPrice,
      );
      const purchaseCurrency = String(
        outcome.data.currency ?? metaCheckoutBidRef.current?.currency ?? currency,
      ).toUpperCase();
      if (Number.isFinite(purchaseValue) && purchaseValue > 0 && purchaseCurrency) {
        trackMetaPurchase({
          orderId,
          value: purchaseValue,
          currency: purchaseCurrency,
          vin: outcome.data.vin ?? nvin,
          paymentMethod: "pok",
        });
        // Google Ads purchase — only after POK payment confirmed by server.
        trackGoogleAdsPurchase({
          transactionId: orderId,
          value: purchaseValue,
          currency: purchaseCurrency,
        });
      }
      clearPokCheckoutSession();
      setPayingPhase("report");
      await submitVinLookupRef.current(
        outcome.data.vin ?? nvin,
        undefined,
        outcome.data.paymentId ?? paymentIdHint ?? pokPaymentId ?? undefined,
      );
    } catch {
      if (!checkoutActiveRef.current) return;
      setErrorMsg(t("checkout_error_capture"));
      setStatus("error");
      setPaymentStarted(false);
    } finally {
      pokConfirmingRef.current = false;
    }
  }, [basePath, pokPaymentId, t, finalPrice, currency]);

  const handlePokSuccess = async () => {
    const orderId = pokOrderIdRef.current ?? pokOrderId;
    const nvin = validateVin() ?? vin.trim().toUpperCase();
    if (!orderId) return;
    // Persist before confirm so a refresh still retries even if this tab dies mid-request.
    if (user?.id) {
      markPokCheckoutAwaitingConfirm({
        orderId,
        userId: user.id,
        vin: nvin || undefined,
        kind: "vin_report",
      });
    }
    if (!nvin) return;
    await confirmPokAndDeliver(orderId, nvin, pokPaymentId);
  };

  // Resume POK confirm after refresh / tab restore (webhook may have completed payment server-side).
  useEffect(() => {
    if (postAuthPrefillLandingRef.current) return;
    if (!isLoaded || !isSignedIn || !vinIsValid || peekLoadingUi) return;
    if (!pubSettings?.pokEnabled || pubSettingsLoading) return;
    if (pokResumeAttemptedRef.current || pokConfirmingRef.current) return;
    if (isFreeCoupon) return;
    if (payMethod === "paypal" && !pokOrderId) return;

    const session = readPokCheckoutSession(user?.id);
    if (!session || session.kind === "credit_pack") return;
    if (session.phase !== "confirm") return;
    if (session.vin && session.vin !== normalizedVin) return;
    if (peekForVin?.alreadyUnlocked && peekForVin.lookupId) return;

    pokResumeAttemptedRef.current = true;
    pokOrderIdRef.current = session.orderId;
    setPokOrderId(session.orderId);
    setPayMethod("card");
    void confirmPokAndDeliver(session.orderId, normalizedVin);
  }, [
    isLoaded,
    isSignedIn,
    vinIsValid,
    peekLoadingUi,
    normalizedVin,
    peekForVin?.alreadyUnlocked,
    peekForVin?.lookupId,
    pubSettings?.pokEnabled,
    pubSettingsLoading,
    isFreeCoupon,
    payMethod,
    pokOrderId,
    confirmPokAndDeliver,
    user?.id,
  ]);

  const isBusy = status === "creating" || status === "paying";
  const vehicleTitle = peekForVin ? formatVehicleTitle(peekForVin) : null;
  const showDecoderPreview = !!peekForVin && !peekLoadingUi && !!vehicleTitle;
  const showVinQualityWarning =
    vinIsValid
    && !!peekForVin
    && !peekLoadingUi
    && !isTrustworthyVinDecode(peekForVin)
    // Archive confirmed the chassis — don't scare the user when free decode lacks WMI/make.
    && peekForVin.dataAvailable !== true;
  const showVinPendingDoubleCheck = vinIsValid && !!peekForVin && !peekLoadingUi && shouldShowPendingVinDoubleCheck(peekForVin);
  const vehicleTooOld =
    vinIsValid &&
    !!peekForVin &&
    !peekLoadingUi &&
    (peekForVin.vehicleTooOld === true || isVehicleTooOldForLookup(peekForVin.year));
  const paymentAllowed = !vinLookupDisabled && peekForVin?.dataAvailable === true && !peekForVin?.checkUnavailable && !vehicleTooOld;
  const paymentSettingsReady = paymentSettingsHydrated;
  const checkoutDataReady =
    vinIsValid &&
    !peekLoadingUi &&
    !!peekForVin &&
    paymentAllowed &&
    paymentSettingsReady;
  const showCardTab =
    !!pubSettings?.pokEnabled
    || (
      !!pubSettings?.paypalEnableCards
      && !!pubSettings?.paypalClientId
      && cardEligible === "yes"
    );
  /** POK charged but server confirm failed — retry confirm, do not create a second order. */
  const pokAwaitingConfirmRetry =
    payMethod === "card"
    && !!pubSettings?.pokEnabled
    && !!pokOrderId
    && status === "error"
    && readPokCheckoutSession(user?.id)?.phase === "confirm";
  // Hide method tabs when PayPal is UI-hidden (card-only) or when PayPal is unavailable.
  const showPaymentMethodTabs =
    checkoutDataReady &&
    showCardTab &&
    !paypalHidden &&
    !!pubSettings?.paypalClientId &&
    !isFreeCoupon &&
    status !== "success" &&
    !pokAwaitingConfirmRetry;
  const showProceedButton =
    checkoutDataReady &&
    (status === "idle" || status === "error" || (status === "creating" && payMethod === "paypal")) &&
    (payMethod === "card" || !paymentStarted) &&
    (
      !(payMethod === "card" && pubSettings?.pokEnabled && !!pokOrderId)
      || pokAwaitingConfirmRetry
    );
  const showCreditsOption =
    canPayWithCredits && showProceedButton && paymentAllowed && !paymentStarted && !pokAwaitingConfirmRetry;
  const vinLocked = (paymentStarted || pokAwaitingConfirmRetry) && !isFreeCoupon;
  const showVehicleTooOldNotice = vehicleTooOld;
  const showVinNoDataNotice =
    vinIsValid &&
    !!peekForVin &&
    !peekLoadingUi &&
    peekForVin.dataAvailable === false &&
    !peekForVin.checkUnavailable &&
    !peekForVin.manualPending &&
    !showVinQualityWarning &&
    !showVehicleTooOldNotice;
  const showCouponSection =
    !paymentStarted && !pokAwaitingConfirmRetry && status !== "creating" && status !== "paying";
  const showPaymentLogos =
    paymentAllowed &&
    !isFreeCoupon &&
    status !== "success" &&
    (
      // PayPal trust strip only before payment is opened; hide once PayPal buttons are shown
      (payMethod === "paypal" && !!pubSettings?.paypalClientId && !paymentStarted)
      || (payMethod === "card" && !!pubSettings?.pokEnabled)
    );
  const mileagePreviewStartYear =
    peekForVin?.year && peekForVin.year >= 1980 && peekForVin.year <= 2024
      ? peekForVin.year
      : 2012;
  const mileagePreviewEndYear = 2026;
  const showLockedPreview =
    vinIsValid &&
    !peekLoadingUi &&
    !peekError &&
    !!peekForVin &&
    peekForVin.dataAvailable === true &&
    !peekForVin.checkUnavailable &&
    !showVinQualityWarning;

  const seoLang = parseLangFromPath(window.location.pathname, import.meta.env.BASE_URL.replace(/\/$/, "")) ?? language;

  if (!isLoaded || !isSignedIn) return null;

  return (
    <>
      <SEOHead
        title={`${t("checkout_title")} — kmcheck.com`}
        description={t("checkout_subtitle")}
        lang={seoLang}
        noIndex
      />
    <div className="relative min-h-[80vh] py-5 sm:py-8 px-3 sm:px-4 pb-20 sm:pb-12 overflow-hidden">
      {/* Ambient — quiet top wash; dots barely visible */}
      <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(#16a34a_1px,transparent_1px)] [background-size:32px_32px] opacity-[0.025] dark:opacity-[0.06]" />
      <div className="pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-screen -z-10 bg-[radial-gradient(ellipse_70%_45%_at_50%_0%,rgba(34,197,94,0.07),transparent)] dark:bg-[radial-gradient(ellipse_70%_45%_at_50%_0%,rgba(34,197,94,0.12),transparent)]" />

      <motion.div
        initial={lightMotion ? false : { opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: lightMotion ? 0 : 0.32 }}
        className="max-w-5xl xl:max-w-6xl mx-auto"
      >
        <VinLookupDisabledBanner className="mb-4 sm:mb-5" />
        {/* Header */}
        <div className="text-center mb-6 sm:mb-8 px-1">
          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight">{t("checkout_title")}</h1>
          <p className="text-muted-foreground text-sm sm:text-base mt-2 flex items-center justify-center gap-1.5 max-w-lg mx-auto leading-snug">
            <ShieldCheck className="h-4 w-4 text-primary/65 shrink-0" />
            {t("checkout_subtitle")}
          </p>
        </div>

        {/* Step indicator */}
        {(() => {
          const currentStep =
            status === "success" ? 2 : paymentStarted ? 1 : 0;
          const steps = [
            { labelKey: "checkout_step_vin", icon: Car },
            { labelKey: "checkout_step_pay", icon: CreditCard },
            { labelKey: "checkout_step_done", icon: CheckCircle2 },
          ] as const;
          const isPaying = status === "creating" || status === "paying";

          return (
            <nav
              aria-label={t("checkout_title")}
              className="mb-5 sm:mb-7 mx-auto w-full max-w-xs sm:max-w-sm px-1 sm:px-4"
            >
              <ol className="flex items-start justify-center sm:justify-stretch w-full">
                {steps.map((step, i) => {
                  const isComplete = i < currentStep;
                  const isCurrent = i === currentStep;
                  const isUpcoming = i > currentStep;
                  const StepIcon = step.icon;
                  const showPaySpinner = i === 1 && isPaying && isCurrent;

                  return (
                    <li
                      key={step.labelKey}
                      className={cn(
                        "flex items-start shrink-0",
                        i < steps.length - 1 && "sm:flex-1 sm:min-w-0",
                      )}
                      aria-current={isCurrent ? "step" : undefined}
                    >
                      <div className="flex flex-col items-center gap-1.5 sm:gap-2 w-[3.85rem] sm:w-[4.75rem] shrink-0">
                        <motion.div
                          initial={false}
                          animate={{
                            scale: isCurrent ? 1 : isComplete ? 1 : 0.96,
                          }}
                          transition={{ type: "spring", stiffness: 400, damping: 28 }}
                          className={cn(
                            "relative flex h-6 w-6 sm:h-7 sm:w-7 items-center justify-center rounded-full transition-shadow duration-300",
                            isComplete && "bg-primary text-primary-foreground shadow-sm shadow-primary/25",
                            isCurrent && !isComplete && "bg-primary/10 text-primary ring-2 ring-primary/65 ring-offset-1 ring-offset-background",
                            isUpcoming && "bg-muted/20 text-muted-foreground/30 ring-1 ring-border/30",
                          )}
                        >
                          {isCurrent && !isComplete && (
                            <motion.span
                              className="absolute inset-0 rounded-full ring-2 ring-primary/25"
                              animate={{ scale: [1, 1.15, 1], opacity: [0.45, 0, 0.45] }}
                              transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
                              aria-hidden
                            />
                          )}
                          {isComplete ? (
                            <Check className="h-3 w-3 sm:h-3.5 sm:w-3.5" strokeWidth={2.75} aria-hidden />
                          ) : showPaySpinner ? (
                            <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                          ) : (
                            <StepIcon
                              className={cn(
                                "h-3 w-3 sm:h-3.5 sm:w-3.5",
                                isCurrent ? "stroke-[2.25px]" : isUpcoming ? "stroke-2 opacity-40" : "stroke-2 opacity-75",
                              )}
                              aria-hidden
                            />
                          )}
                        </motion.div>
                        <span
                          className={cn(
                            "text-[10px] sm:text-[11px] text-center leading-tight max-w-[3.85rem] sm:max-w-none sm:whitespace-nowrap transition-colors",
                            isComplete && "font-semibold text-foreground/85",
                            isCurrent && "font-bold text-primary",
                            isUpcoming && "font-medium text-muted-foreground/35",
                          )}
                        >
                          {t(step.labelKey)}
                        </span>
                      </div>

                      {i < steps.length - 1 && (
                        <div
                          className={cn(
                            "relative mt-3 sm:mt-3.5 w-6 sm:w-auto sm:mx-2 sm:flex-1 sm:min-w-[1.25rem] h-0.5 rounded-full overflow-hidden shrink-0",
                            i < currentStep ? "bg-muted/70" : "bg-muted/30",
                          )}
                          aria-hidden
                        >
                          <motion.div
                            className="absolute inset-y-0 left-0 rounded-full bg-primary/80"
                            initial={false}
                            animate={{ width: i < currentStep ? "100%" : "0%" }}
                            transition={{ duration: 0.4, ease: [0.4, 0, 0.2, 1] }}
                          />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </nav>
          );
        })()}

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_420px] xl:grid-cols-[1fr_440px] gap-4 sm:gap-5 lg:gap-7 items-start">

          {/* ── LEFT: Vehicle Preview Card ──────────────────────── */}
          <div className={cn(
            CHECKOUT_PANEL,
            "order-2 lg:order-1 isolate [transform:translateZ(0)] mt-1 lg:mt-0",
            showLockedPreview && "border-primary/15 dark:border-primary/20 shadow-[0_6px_28px_rgba(34,197,94,0.06)] dark:shadow-[0_6px_28px_rgba(34,197,94,0.12)]",
          )}>
            {showLockedPreview && (
              <div className="h-0.5 bg-gradient-to-r from-primary via-primary/40 to-transparent" />
            )}

            {/* VIN input row */}
            <div className="px-5 sm:px-6 py-4 border-b border-border/50 bg-muted/25 dark:bg-white/[0.02]">
              <label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/80 block mb-2">{t("checkout_vin_label")}</label>
              <div className="relative group" dir="ltr">
                <Input
                  dir="ltr"
                  placeholder={t("vin_placeholder")}
                  value={vin}
                  onChange={(e) => handleVinInputChange(e.target.value)}
                  maxLength={17}
                  readOnly={vinLocked}
                  className={cn(
                    "vin-input-ltr font-mono tracking-widest h-12 text-sm sm:text-base text-left placeholder:text-left shadow-none transition-shadow",
                    vinLocked ? "pr-[7.5rem] bg-muted/50 cursor-default" : "pr-20",
                    !vinLocked && vinIsValid && "border-green-500/40 focus-visible:ring-green-500/25",
                  )}
                  disabled={isBusy}
                  inputMode="text"
                  autoCapitalize="characters"
                  spellCheck={false}
                />
                <div
                  className={cn(
                    "absolute right-2 sm:right-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5",
                    vinLocked ? "pointer-events-auto" : "pointer-events-none",
                  )}
                >
                  {vinLocked ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1 px-2 sm:px-2.5 text-[10px] sm:text-xs font-semibold text-muted-foreground hover:text-destructive hover:border-destructive/40 shrink-0"
                      onClick={handleUnlockVinForEdit}
                      disabled={isBusy}
                      title={t("checkout_vin_remove_hint")}
                    >
                      <X className="h-3.5 w-3.5 shrink-0" />
                      <span className="hidden sm:inline">{t("checkout_vin_remove")}</span>
                    </Button>
                  ) : (
                    <>
                      <span className={`text-[10px] font-mono tabular-nums ${vinIsValid ? "text-green-600 dark:text-green-400" : "text-muted-foreground"}`}>
                        {t("checkout_vin_char_count").replace("{count}", String(normalizedVin.length))}
                      </span>
                      {vinIsValid && (
                        peekLoadingUi
                          ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                          : peekForVin
                            ? <CheckCircle2 className="h-4 w-4 text-green-500" />
                            : peekError
                              ? <AlertTriangle className="h-4 w-4 text-amber-500" />
                              : null
                      )}
                    </>
                  )}
                </div>
              </div>
              {vinError && <p className="text-xs text-destructive mt-1.5">{vinError}</p>}
            </div>

            {/* VIN quality warning — bad decode, or valid decode heading to manual pending */}
            <AnimatePresence>
              {(showVinQualityWarning || showVinPendingDoubleCheck) && (
                <motion.div
                  key="vin-warning"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  style={{ overflow: "hidden" }}
                >
                  {showVinQualityWarning ? (
                    <VinDecodeRecheckHint className="border-0 border-b rounded-none px-4 sm:px-5 py-3.5" />
                  ) : (
                    <VinPendingDoubleCheckHint className="border-0 border-b rounded-none px-4 sm:px-5 py-3.5" />
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Vehicle identity — only when decoder result looks valid */}
            <div className={cn(!showLockedPreview && "border-b")}>
              {!vinIsValid ? (
                <div className="flex flex-col items-center justify-center px-5 sm:px-6 py-8 sm:py-7 text-center text-muted-foreground gap-2.5">
                  <div className="h-14 w-14 rounded-2xl bg-muted/50 flex items-center justify-center ring-1 ring-border/40">
                    <Car className="h-7 w-7 opacity-30" />
                  </div>
                  <p className="text-sm font-medium max-w-xs leading-snug text-muted-foreground/90">{t("checkout_enter_vin_prompt")}</p>
                </div>
              ) : peekLoadingUi ? (
                <div className="space-y-2.5 px-5 sm:px-6 py-5">
                  <Skeleton className="h-7 w-48 rounded-lg" />
                  <Skeleton className="h-4 w-28 rounded" />
                </div>
              ) : showDecoderPreview && peekForVin ? (
                <motion.div
                  key={peekForVin.vin}
                  initial={{ opacity: 0, scale: 0.97 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.3 }}
                  className="px-5 sm:px-6 pt-4 pb-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <CarMakeLogo
                      make={peekForVin.make}
                      alt={peekForVin.make ?? undefined}
                      priority
                      showFallback={false}
                      className="h-12 w-12 sm:h-14 sm:w-14 rounded-xl"
                      iconClassName="h-5 w-5 sm:h-6 sm:w-6"
                    />
                    <div className="min-w-0 flex-1">
                      <h2 className="text-foreground dark:text-white font-bold text-base sm:text-lg leading-tight break-words">
                        {vehicleTitle}
                      </h2>
                      <p className="text-muted-foreground/55 dark:text-white/25 text-[10px] sm:text-[11px] font-mono tracking-wide mt-1 break-all">
                        {peekForVin.vin}
                      </p>
                    </div>
                  </div>
                </motion.div>
              ) : peekForVin && vinIsValid && !peekLoadingUi ? (
                <div className="flex flex-col items-center text-center gap-2.5 px-5 sm:px-6 py-4 sm:py-3">
                  <div className="inline-flex items-center gap-2 rounded-xl border border-border/60 bg-muted/30 px-3 py-2 max-w-full">
                    <CheckCircle2 className="h-4 w-4 text-green-600 shrink-0" />
                    <span className="font-mono text-xs sm:text-sm tracking-wider break-all">{peekForVin.vin}</span>
                  </div>
                  <div>
                    <p className="text-sm font-semibold">{t("checkout_vin_ready_title")}</p>
                    <p className="text-xs text-muted-foreground mt-1 max-w-sm leading-relaxed">{t("checkout_vin_ready_desc")}</p>
                  </div>
                </div>
              ) : peekError ? (
                <div className="flex items-center gap-3 px-5 sm:px-6 py-4">
                  <div className="h-10 w-10 rounded-xl bg-amber-500/10 flex items-center justify-center shrink-0">
                    <AlertTriangle className="h-5 w-5 text-amber-500" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{t("checkout_preview_unavailable")}</p>
                    <p className="text-xs text-muted-foreground leading-relaxed">{t("checkout_preview_unavailable_desc")}</p>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Locked data rows — demo-card style */}
            {showLockedPreview && (
            <div className="border-t border-border/40 dark:border-white/[0.05] bg-muted/15 dark:bg-white/[0.015]">
              {LOCKED_ROWS.map(({ icon: Icon, labelKey, blur, blurKey }, i) => (
                <motion.div
                  key={labelKey}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.04 * i, duration: 0.22 }}
                  className={cn(
                    PREVIEW_ROW,
                    labelKey === "mileage_verification" && "flex-col items-stretch gap-2",
                  )}
                >
                  {labelKey === "mileage_verification" ? (
                    <>
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <Gauge className={cn(PREVIEW_ICO, "text-orange-600 dark:text-orange-400")} />
                          <span className={PREVIEW_LBL}>{t(labelKey)}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={cn(PREVIEW_BLUR, "max-w-[110px] sm:max-w-none truncate text-orange-700 dark:text-orange-300")}
                            aria-hidden
                          >
                            {blur}
                          </span>
                          <div className="h-5 w-5 rounded-full bg-muted/80 dark:bg-white/[0.06] border border-border/50 dark:border-white/[0.08] flex items-center justify-center">
                            <Lock className="h-2.5 w-2.5 text-muted-foreground/65" />
                          </div>
                        </div>
                      </div>
                      <div className="h-1.5 rounded-full bg-muted/80 dark:bg-white/8 overflow-hidden">
                        <div
                          className="h-1.5 rounded-full bg-orange-500 dark:bg-orange-500/85 blur-[1.5px] w-[89%] select-none"
                          aria-hidden
                        />
                      </div>
                      <div className="flex justify-between text-[10px] tabular-nums text-muted-foreground/70 select-none" aria-hidden>
                        <span className="blur-[2.5px]">{mileagePreviewStartYear}</span>
                        <span className="blur-[2.5px]">{mileagePreviewEndYear}</span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center gap-2 min-w-0">
                        <Icon className={PREVIEW_ICO} />
                        <span className={PREVIEW_LBL}>{t(labelKey)}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={cn(PREVIEW_BLUR, "max-w-[100px] sm:max-w-none truncate")} aria-hidden>
                          {blurKey ? t(blurKey) : blur}
                        </span>
                        <div className="h-5 w-5 rounded-full bg-muted/80 dark:bg-white/[0.06] border border-border/50 dark:border-white/[0.08] flex items-center justify-center">
                          <Lock className="h-2.5 w-2.5 text-muted-foreground/65" />
                        </div>
                      </div>
                    </>
                  )}
                </motion.div>
              ))}
            </div>
            )}

            {/* Unlock CTA at bottom of preview */}
            {showLockedPreview && (
            <div className="px-5 sm:px-6 py-3.5 bg-muted/20 dark:bg-white/[0.02] border-t border-border/40 dark:border-white/[0.05] flex items-start sm:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <div className="h-6 w-6 rounded-full bg-primary/10 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
                  <Zap className="h-3 w-3 text-primary" />
                </div>
                <span className="text-xs sm:text-[13px] leading-relaxed font-medium text-foreground/80">
                  {t("checkout_instant_delivery")}
                </span>
              </div>
              <Badge variant="secondary" className="text-[10px] px-2 py-0.5 font-bold shrink-0 bg-primary/10 text-primary border-primary/20">
                {t("checkout_checks_badge").replace("{n}", String(LOCKED_ROWS.length))}
              </Badge>
            </div>
            )}
          </div>

          {/* ── RIGHT: Order Summary + Payment ──────────────────── */}
          <div className="space-y-3.5 sm:space-y-4 order-1 lg:order-2 lg:sticky lg:top-24">

            {/* Unified payment panel */}
            <div className={CHECKOUT_PANEL}>
              <div className="px-5 sm:px-6 py-3.5 border-b border-border/50 bg-muted/20 dark:bg-white/[0.02]">
                <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/80 mb-0.5">{t("order_summary")}</p>
                <p className="font-bold text-base sm:text-lg tracking-tight">{t("checkout_report_title")}</p>

                {/* Mobile — vehicle identity under report line (desktop shows full card below) */}
                <div className="lg:hidden mt-2.5">
                  {vinIsValid && peekLoadingUi ? (
                    <div className="rounded-lg border border-border/50 bg-background/50 px-3 py-2.5 space-y-2">
                      <Skeleton className="h-4 w-32 rounded" />
                      <Skeleton className="h-3.5 w-44 rounded" />
                    </div>
                  ) : vinIsValid && peekForVin ? (
                    <div className="rounded-lg border border-border/50 bg-background/60 dark:bg-background/30 px-3 py-2.5">
                      {vehicleTitle ? (
                        <div className="flex items-center gap-2.5 min-w-0">
                          <CarMakeLogo
                            make={peekForVin.make}
                            alt={peekForVin.make ?? vehicleTitle}
                            showFallback={false}
                            className="h-9 w-9 rounded-lg"
                            iconClassName="h-4 w-4"
                          />
                          <p className="font-semibold text-sm leading-snug text-foreground truncate min-w-0 flex-1">
                            {vehicleTitle}
                          </p>
                        </div>
                      ) : null}
                      <div
                        className={cn(
                          "flex items-center gap-2 min-w-0",
                          vehicleTitle && "mt-2 pt-2 border-t border-border/40",
                        )}
                      >
                        <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground shrink-0">
                          {t("vin_label")}
                        </span>
                        <span className="font-mono text-[11px] tracking-wide text-foreground/70 truncate">
                          {peekForVin.vin}
                        </span>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
              <div className="px-5 sm:px-6 py-4 space-y-3.5">
                {/* Price breakdown */}
                <div className="space-y-2 text-sm">
                  {catalogDiscountAmount > 0 && standardPrice != null ? (
                    <>
                      <div className="flex justify-between items-baseline gap-3 text-muted-foreground">
                        <span>{t("checkout_standard_price")}</span>
                        {pricingLoading ? (
                          <Skeleton className="h-4 w-14 rounded" />
                        ) : (
                          <span className="line-through tabular-nums">{fmtPrice(standardPrice)}</span>
                        )}
                      </div>
                      <div className="flex justify-between items-baseline gap-3 text-green-600 dark:text-green-400 font-medium">
                        <span>{t("discount")}</span>
                        {pricingLoading ? (
                          <Skeleton className="h-4 w-14 rounded" />
                        ) : (
                          <span className="tabular-nums">−{fmtPrice(catalogDiscountAmount)}</span>
                        )}
                      </div>
                    </>
                  ) : null}
                  {/* Level 1+ only (€14.99 and lower) — separate from catalog Discount */}
                  {loyaltyDiscountAmount > 0 && (
                    <div className="flex justify-between items-baseline gap-3 text-emerald-600 dark:text-emerald-400 font-medium">
                      <span>
                        {t("loyalty_discount")}
                        {loyalty ? ` · ${t("loyalty_level").replace("{n}", String(loyalty.level))}` : ""}
                      </span>
                      {pricingLoading ? (
                        <Skeleton className="h-4 w-14 rounded" />
                      ) : (
                        <span className="tabular-nums">−{fmtPrice(loyaltyDiscountAmount)}</span>
                      )}
                    </div>
                  )}
                  {couponDiscountAmount > 0 && (
                    <div className="flex justify-between items-baseline gap-3 text-green-600 dark:text-green-400 font-medium">
                      <span>
                        {t("checkout_coupon_discount")}
                        {couponResult?.type === "percent" ? ` (${couponResult.value}%)` : ""}
                      </span>
                      <span className="tabular-nums">−{fmtPrice(couponDiscountAmount)}</span>
                    </div>
                  )}
                  <div className="rounded-xl bg-muted/40 border border-border/50 px-4 py-3 flex justify-between items-center mt-1.5 gap-3">
                    <span className="font-bold text-base">{t("total")}</span>
                    <div className="flex items-center gap-2 flex-wrap justify-end">
                      {!pricingLoading && isDiscount && promoSavePercent > 0 && finalPrice > 0 && (
                        <Badge className="bg-orange-500 text-white border-0 text-[10px] px-2 py-0.5 font-bold">
                          {t("pricing_save").replace("{n}", String(promoSavePercent))}
                        </Badge>
                      )}
                      <span className="text-2xl sm:text-3xl font-black text-primary tabular-nums tracking-tight">
                        {pricingLoading ? (
                          <Skeleton className="h-8 w-24 rounded inline-block" />
                        ) : couponResult && finalPrice === 0 ? (
                          <span className="text-green-600 dark:text-green-400">{t("free")}</span>
                        ) : (
                          <PriceAmount
                            amount={finalPrice}
                            currencySymbol={currencySymbol}
                            centsClassName="text-[0.62em] text-primary"
                          />
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Coupon — hidden once user proceeds to payment */}
                {showCouponSection && (
                <div className="border-t border-border/40 pt-2">
                  {!couponResult && (
                    <button
                      type="button"
                      onClick={() => setCouponOpen(o => !o)}
                      className="flex items-center gap-1.5 text-xs text-muted-foreground/80 hover:text-foreground transition-colors w-full py-0.5"
                    >
                      <Tag className="h-3 w-3" />
                      <span>{t("coupon_code")}</span>
                      <ChevronDown className={`h-3 w-3 ml-auto transition-transform duration-200 ${couponOpen ? "rotate-180" : ""}`} />
                    </button>
                  )}
                  <AnimatePresence mode="wait">
                    {couponResult ? (
                      <motion.div
                        key="applied"
                        initial={{ opacity: 0, scale: 0.96 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.96 }}
                        className="flex items-center justify-between p-2.5 rounded-xl bg-green-50/80 dark:bg-green-950/35 border border-green-200/80 dark:border-green-800/70"
                      >
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="h-4 w-4 text-green-600 shrink-0" />
                          <div>
                            <p className="text-xs font-bold text-green-700 dark:text-green-400">{couponResult.code}</p>
                            <p className="text-[10px] text-green-600/80 dark:text-green-500">
                              {couponResult.type === "percent" ? `${couponResult.value}% off` : `${fmtPrice(couponResult.value)} off`}
                              {" "}— saves {fmtPrice(couponResult.discountAmount)}
                            </p>
                          </div>
                        </div>
                        <button onClick={handleRemoveCoupon} disabled={isBusy} className="text-muted-foreground hover:text-foreground p-0.5">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </motion.div>
                    ) : couponOpen ? (
                      <motion.div key="input" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} style={{ overflow: "hidden" }}>
                        <div className="flex gap-1.5">
                          <Input
                            placeholder={t("coupon_placeholder")}
                            value={couponCode}
                            onChange={(e) => { setCouponCode(e.target.value.toUpperCase()); setCouponError(""); }}
                            className="h-9 font-mono text-xs uppercase"
                            disabled={isBusy || couponLoading}
                            onKeyDown={(e) => { if (e.key === "Enter") handleApplyCoupon(); }}
                          />
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-9 shrink-0 px-3 text-xs"
                            onClick={handleApplyCoupon}
                            disabled={isBusy || couponLoading || !couponCode.trim()}
                          >
                            {couponLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : t("apply")}
                          </Button>
                        </div>
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                  {couponError && <p className="text-xs text-destructive mt-2">{couponError}</p>}
                </div>
                )}

                {/* Payment section */}
                <div className="border-t border-border/40 pt-2.5 space-y-2">
                  {showVehicleTooOldNotice && (
                    <div className="flex items-start gap-3 p-4 rounded-xl border border-amber-200 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/30">
                      <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm font-semibold text-amber-700 dark:text-amber-400">{t("checkout_vehicle_too_old_title")}</p>
                        <p className="text-xs text-amber-600/80 dark:text-amber-500 mt-0.5">{t("checkout_vehicle_too_old_desc")}</p>
                      </div>
                    </div>
                  )}

                  {showVinNoDataNotice && (
                    <div className="flex items-start gap-3 p-4 rounded-xl border border-amber-200 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/30">
                      <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm font-semibold text-amber-700 dark:text-amber-400">{t("vin_not_in_db")}</p>
                        <p className="text-xs text-amber-600/80 dark:text-amber-500 mt-0.5">
                          {peekForVin?.vinNoAccess ? t("checkout_vin_no_access_desc") : t("checkout_no_data_desc")}
                        </p>
                      </div>
                    </div>
                  )}

                  {vinIsValid && peekForVin?.checkUnavailable && !peekForVin.manualPending && (
                    <div className="flex items-start gap-3 p-4 rounded-xl border border-amber-200 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/30">
                      <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm font-semibold text-amber-700 dark:text-amber-400">{t("checkout_check_unavailable_title")}</p>
                        <p className="text-xs text-amber-600/80 dark:text-amber-500 mt-0.5">
                          {peekForVin.checkUnavailableCode
                            ? translateClientError(t, peekForVin.checkUnavailableCode)
                            : t("checkout_check_unavailable_desc")}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Credits first when available (hidden once PayPal/Card payment is opened) */}
                  {showCreditsOption && (
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => void handlePayWithCredits()}
                        disabled={isBusy}
                        className={cn(
                          "w-full rounded-xl border border-primary/20 bg-primary/[0.05]",
                          "px-3 py-2.5 text-left transition-colors",
                          "hover:bg-primary/[0.09] hover:border-primary/35",
                          "disabled:opacity-60 disabled:pointer-events-none",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35",
                        )}
                      >
                        <span className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
                            {isBusy
                              ? <Loader2 className="h-4 w-4 animate-spin" />
                              : <Coins className="h-4 w-4" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-bold text-foreground leading-tight">
                              {isBusy ? `${t("processing")}…` : t("checkout_pay_with_credits")}
                            </span>
                            <span className="block mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                              {t("checkout_credits_left").replace("{n}", String(creditBalance))}
                            </span>
                          </span>
                        </span>
                      </button>
                      <div className="relative flex items-center gap-3 py-0.5" aria-hidden>
                        <div className="h-px flex-1 bg-border/60" />
                        <span className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/70">
                          {t("or")}
                        </span>
                        <div className="h-px flex-1 bg-border/60" />
                      </div>
                    </div>
                  )}

                  {/* Payment method tabs — stay visible after PayPal/Card is opened */}
                  {showPaymentMethodTabs && (
                    <div className="flex rounded-xl border border-border/60 overflow-hidden text-sm font-semibold bg-muted/25 p-1 gap-1">
                      <button
                        type="button"
                        className={cn(
                          "flex-1 py-2.5 rounded-lg flex items-center justify-center gap-1.5 transition-all duration-200",
                          payMethod === "paypal"
                            ? paymentStarted
                              ? "bg-primary text-primary-foreground shadow-sm shadow-primary/20"
                              : "bg-background text-foreground shadow-sm ring-1 ring-border/50"
                            : "text-muted-foreground/80 hover:text-foreground hover:bg-background/50",
                        )}
                        onClick={() => {
                          if (payMethod === "paypal") return;
                          // Switching from card → PayPal chooser from start
                          paypalInstanceRef.current?.close();
                          paypalInstanceRef.current = null;
                          pendingPaypalOrderRef.current = null;
                          paypalFlowPhaseRef.current = "idle";
                          clearCheckoutPaymentResumeState();
                          clearPokCheckoutSession();
                          pokOrderIdRef.current = null;
                          setPaymentStarted(false);
                          setPokOrderId(null);
                          setPokPaymentId(null);
                          if (paypalContainerRef.current) paypalContainerRef.current.innerHTML = "";
                          setPayMethod("paypal");
                          setStatus("idle");
                          setErrorMsg("");
                        }}
                      >
                        {t("checkout_pay_method_paypal")}
                      </button>
                      <button
                        type="button"
                        className={cn(
                          "flex-1 py-2.5 rounded-lg flex items-center justify-center gap-1.5 transition-all duration-200",
                          payMethod === "card"
                            ? paymentStarted
                              ? "bg-primary text-primary-foreground shadow-sm shadow-primary/20"
                              : "bg-background text-foreground shadow-sm ring-1 ring-border/50"
                            : "text-muted-foreground/80 hover:text-foreground hover:bg-background/50",
                        )}
                        onClick={() => {
                          if (payMethod === "card") return;
                          // Switching from PayPal → Card chooser from start
                          paypalInstanceRef.current?.close();
                          paypalInstanceRef.current = null;
                          pendingPaypalOrderRef.current = null;
                          paypalFlowPhaseRef.current = "idle";
                          clearCheckoutPaymentResumeState();
                          clearPokCheckoutSession();
                          pokOrderIdRef.current = null;
                          setPaymentStarted(false);
                          setPokOrderId(null);
                          setPokPaymentId(null);
                          if (paypalContainerRef.current) paypalContainerRef.current.innerHTML = "";
                          setPayMethod("card");
                          setStatus("idle");
                          setErrorMsg("");
                        }}
                      >
                        <CreditCard className="h-3.5 w-3.5" />
                        {t("checkout_pay_method_card")}
                      </button>
                    </div>
                  )}

                  {/* Hosted card fields (PayPal) or POK GuestCheckoutForm.
                      Keep POK form mounted once we have an orderId even if peek flickers —
                      unmounting right after a successful create looks like payment failure. */}
                  {payMethod === "card" && !isFreeCoupon && (paymentAllowed || !!pokOrderId) && (
                    <div className="space-y-3 [color-scheme:none]">
                      {pubSettings?.pokEnabled ? (
                        pokOrderId && !pokAwaitingConfirmRetry ? (
                          <PokGuestCheckout
                            orderId={pokOrderId}
                            pokEnv={pokSdkEnv}
                            onSuccess={() => { void handlePokSuccess(); }}
                            onError={(err) => {
                              // Wallet setup GENERAL_ERROR: card fields still work — ignore.
                              if (!err.i18nKey && !err.remount) return;
                              // Real GENERAL_ERROR replaces POK form with a dead panel — clear
                              // orderId so "Pay by card" can create a fresh order (POK docs).
                              if (err.remount) {
                                clearPokCheckoutSession();
                                pokOrderIdRef.current = null;
                                setPokOrderId(null);
                                setPokPaymentId(null);
                                setPaymentStarted(false);
                              }
                              if (err.message) setErrorMsg(err.message);
                              setStatus("error");
                            }}
                          />
                        ) : status === "creating" ? (
                          <div className="space-y-3 rounded-xl border border-border/60 bg-muted/20 p-4" aria-busy="true">
                            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                              {t("checkout_card_loading")}
                            </div>
                            <div className="space-y-2">
                              <div className="h-10 rounded-lg bg-muted/70 animate-pulse" />
                              <div className="grid grid-cols-2 gap-2">
                                <div className="h-10 rounded-lg bg-muted/70 animate-pulse" />
                                <div className="h-10 rounded-lg bg-muted/70 animate-pulse" />
                              </div>
                              <div className="h-10 rounded-lg bg-muted/70 animate-pulse" />
                            </div>
                          </div>
                        ) : null
                      ) : pubSettings?.paypalEnableCards ? (
                        cardEligible === "no" ? (
                          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-700 dark:text-amber-400 text-center">
                            {t("checkout_card_not_available")}
                          </div>
                        ) : (
                          <>
                            <div className="space-y-1.5">
                              <p className="text-xs font-semibold text-muted-foreground">{t("checkout_card_number")}</p>
                              <div
                                id="hf-card-number"
                                className="h-11 rounded-lg border border-border/60 bg-muted/20 px-3 focus-within:ring-2 focus-within:ring-primary/20 focus-within:border-primary/30"
                              />
                              {cardErrors.number && <p className="text-xs text-destructive">{cardErrors.number}</p>}
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                              <div className="space-y-1.5">
                                <p className="text-xs font-semibold text-muted-foreground">{t("checkout_card_expiry")}</p>
                                <div
                                  id="hf-expiry"
                                  className="h-11 rounded-lg border border-border/60 bg-muted/20 px-3 focus-within:ring-2 focus-within:ring-primary/20 focus-within:border-primary/30"
                                />
                                {cardErrors.expirationDate && <p className="text-xs text-destructive">{cardErrors.expirationDate}</p>}
                              </div>
                              <div className="space-y-1.5">
                                <p className="text-xs font-semibold text-muted-foreground">{t("checkout_card_cvv")}</p>
                                <div
                                  id="hf-cvv"
                                  className="h-11 rounded-lg border border-border/60 bg-muted/20 px-3 focus-within:ring-2 focus-within:ring-primary/20 focus-within:border-primary/30"
                                />
                                {cardErrors.cvv && <p className="text-xs text-destructive">{cardErrors.cvv}</p>}
                              </div>
                            </div>
                            {!hostedFieldsReady && (
                              <div className="flex items-center justify-center gap-2 py-1 text-xs text-muted-foreground">
                                <Loader2 className="h-3 w-3 animate-spin" />
                                {t("checkout_card_loading")}
                              </div>
                            )}
                          </>
                        )
                      ) : null}
                    </div>
                  )}

                  {/* Error */}
                  <AnimatePresence>
                    {status === "error" && (
                      <motion.div
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0 }}
                        className="p-3.5 rounded-xl bg-destructive/10 border border-destructive/20 text-sm text-destructive font-medium"
                      >
                        {errorMsg}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Processing state */}
                  {status === "paying" && (
                    <div className="flex items-center justify-center gap-2 py-2 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {isFreeCoupon || payingPhase === "report"
                        ? t("processing_retrieving_data")
                        : t("processing_payment")}
                    </div>
                  )}

                  {/* PayPal buttons render here, where the buyer just tapped. */}
                  {paymentAllowed && !isFreeCoupon && !paypalHidden && (
                    <div ref={paypalContainerRef} className={cn("[color-scheme:none] min-h-0", payMethod === "card" && "hidden")} />
                  )}

                  {/* Proceed / Pay by Card / Free button */}
                  {showProceedButton && (
                    <Button
                      className="mt-1.5 w-full h-11 sm:h-12 text-[15px] font-bold rounded-xl gap-2 shadow-sm shadow-primary/10 hover:shadow-md hover:shadow-primary/15 transition-shadow"
                      onClick={() => {
                        if (pokAwaitingConfirmRetry) {
                          const orderId = pokOrderIdRef.current ?? pokOrderId;
                          const nvin = validateVin() ?? vin.trim().toUpperCase();
                          if (orderId && nvin) void confirmPokAndDeliver(orderId, nvin, pokPaymentId);
                          return;
                        }
                        if (!isFreeCoupon && payMethod === "card") {
                          void handleCardPayment();
                          return;
                        }
                        void handleProceedToPayment();
                      }}
                      disabled={
                        isBusy
                        || (
                          !isFreeCoupon
                          && payMethod === "card"
                          && !pubSettings?.pokEnabled
                          && !pokAwaitingConfirmRetry
                          // Card-only locales never load PayPal Hosted Fields — don't gray-out the CTA.
                          && !paypalHidden
                          && (!hostedFieldsReady || cardEligible === "no")
                        )
                      }
                    >
                      {isBusy
                        ? <><Loader2 className="h-4 w-4 animate-spin" /> {t("processing")}…</>
                        : pokAwaitingConfirmRetry
                          ? <><Lock className="h-4 w-4" />{t("retry")}</>
                          : isFreeCoupon
                            ? <><Zap className="h-4 w-4" />{t("get_free_report")}</>
                            : payMethod === "card"
                              ? <><CreditCard className="h-4 w-4" />{t("checkout_pay_by_card")}</>
                              : <><Lock className="h-4 w-4" />{t("checkout_pay_with_paypal")}</>
                      }
                    </Button>
                  )}

                  {/* Sticky last-known-good + no-fetch-in-flight — never flash on tab-focus blips. */}
                  {showPaymentNotConfiguredBanner ? (
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-700 dark:text-amber-400 text-center">
                      {t("checkout_payment_not_configured")}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            {showPaymentLogos && (
              <div className={cn(
                CHECKOUT_PANEL,
                "px-4 border-border/50 shadow-none",
                payMethod === "paypal" ? "pt-2.5 pb-1" : "py-2.5",
              )}>
                <CheckoutPaymentLogos provider={payMethod === "card" ? "pok" : "paypal"} />
              </div>
            )}
          </div>
        </div>
      </motion.div>
    </div>
    </>
  );
}
