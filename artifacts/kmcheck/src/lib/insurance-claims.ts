import type { Language } from "@/i18n/context";
import {
  localizeProviderDate,
  translateInsuranceClaimDescription as translateInsuranceClaimDescriptionBase,
  translateKoreanProviderText,
} from "@/lib/korean-provider-text";
import {
  formatKoreanWonPlain,
  formatAmountPlain,
  resolveAmountDisplayCurrency,
} from "@/lib/korean-currency";
import {
  sanitizeHistoryEventDescription,
  sanitizeHistoryEventTitle,
} from "@/lib/sanitize-history-dump";

export type InsuranceClaimEntry = {
  date?: string | null;
  type?: string | null;
  lossAmount?: number | null;
  partCost?: number | null;
  laborCost?: number | null;
  paintingCost?: number | null;
  description?: string | null;
  /** Admin-set display currency (KRW | USD | EUR). Absent on provider rows. */
  currency?: string | null;
};

const CLAIM_TYPE_KEYS: Record<string, string> = {
  insurance_own_damage: "insurance_claim_type_own_damage",
  insurance_third_party: "insurance_claim_type_third_party",
  insurance_third_party_own_damage: "insurance_claim_type_third_party_own_damage",
};

export function translateInsuranceClaimType(
  t: (key: string) => string,
  type?: string | null,
): string | null {
  if (!type) return null;
  const key = CLAIM_TYPE_KEYS[type];
  if (key) {
    const translated = t(key);
    if (translated !== key) return translated;
  }
  const human = sanitizeHistoryEventTitle(type) ?? type.replace(/_/g, " ");
  return translateKoreanProviderText(t, human) ?? human;
}

export function localizeInsuranceClaimDate(
  date: string | null | undefined,
  language: Language,
  vehicleYear?: number | null,
  vehicleCountry?: string | null,
): string | null {
  return localizeProviderDate(date, language, vehicleYear, vehicleCountry);
}

/**
 * Drop money clauses already shown in the claim grid / loss badge
 * (e.g. "parts ₩693,520, labor ₩169,280, paint ₩211,870").
 */
export function stripInsuranceCostBreakdownFromDescription(
  description: string | null | undefined,
  opts?: {
    /** Parts / labor / paint rows are in the UI grid. */
    stripBreakdown?: boolean;
    /** Loss amount is already on the badge. */
    stripLossNarrative?: boolean;
    /**
     * Hide verbose "component operations list" descriptions that show up as:
     * "No. 1 Muffler (Detachable); ... Various instrument cables (detachable); ..."
     */
    stripComponentList?: boolean;
  },
): string | null {
  if (!description?.trim()) return null;
  let out = description.trim();

  if (opts?.stripBreakdown) {
    out = out.replace(
      /\b(?:parts|labor|paint(?:ing)?)\s*[: ]?\s*[₩$€]?\s*[\d,.\s]+\s*(?:krw|won)?/gi,
      "",
    );
  }
  if (opts?.stripLossNarrative) {
    out = out.replace(
      /\b(?:paid|estimated\s*repair\s*cost)\s*[: ]?\s*[₩$€]?\s*[\d,.\s]+\s*(?:krw|won)?/gi,
      "",
    );
  }

  if (opts?.stripComponentList) {
    // Heuristic: a component operations list is typically:
    // - semicolon-separated segments
    // - frequent parentheses describing work state: Detachable/Removable/replacement/replace/Sheet Metal/Automatic Door
    // - often starts with "No. <n>"
    const looksLikeComponentOpsList =
      /\bNo\.\s*\d+/i.test(out)
      || (
        // Many segments + at least one common work-state keyword in parentheses.
        (out.match(/;/g)?.length ?? 0) >= 2
        && /\(([^)]+)\)/.test(out)
        && /\b(detachable|removable|replacement|replace|sheet\s*metal|automatic\s*door)\b/i.test(out)
      );
    if (looksLikeComponentOpsList && /\((detachable|removable|replacement|replace|sheet\s*metal|automatic\s*door)[^)]+\)/i.test(out)) {
      return null;
    }
  }

  out = out
    .replace(/[·|,;]\s*[·|,;]+/g, " · ")
    .replace(/^[·|,;\s]+|[·|,;\s]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return out || null;
}

export function translateInsuranceClaimDescription(
  t: (key: string) => string,
  description: string | null | undefined,
): string | null {
  const scrubbed = sanitizeHistoryEventDescription(description);
  if (!scrubbed) return null;
  const withPhrases = translateKoreanProviderText(t, scrubbed) ?? scrubbed;
  return translateInsuranceClaimDescriptionBase(t, withPhrases) ?? withPhrases;
}

export function formatInsuranceAmount(
  amount: number,
  country?: string | null,
  krwPerUsd?: number | null,
  opts?: {
    currency?: string | null;
    accidentType?: string | null;
    accidentCountry?: string | null;
    hasKoreanInsuranceClaims?: boolean;
  },
): string {
  const code = resolveAmountDisplayCurrency({
    currency: opts?.currency,
    vehicleCountry: country,
    accidentType: opts?.accidentType,
    accidentCountry: opts?.accidentCountry,
    hasKoreanInsuranceClaims: opts?.hasKoreanInsuranceClaims,
  });

  if (code === "KRW") {
    return formatKoreanWonPlain(amount, krwPerUsd ?? 0);
  }
  return formatAmountPlain(amount, code);
}

export function formatInsuranceClaimsCount(t: (key: string) => string, count: number): string {
  return t("insurance_claims_count").replace("{count}", String(count));
}
