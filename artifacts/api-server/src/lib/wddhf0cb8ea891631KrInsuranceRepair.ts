/**
 * One-VIN offline repair: WDDHF0CB8EA891631 Korean insurance accidents.
 * Hardcoded from Carstat source-68 truth — no API / CDN calls.
 *
 * Bug: paid=0 rows used labor+paint sums as lossAmount instead of estimate.
 */

import { inferAccidentSeverityFromLossAmount } from "@workspace/accident-severity";

export const WDDHF0CB8EA891631_KR_INSURANCE_REPAIR_V1_MARKER =
  "one_shot:wddhf0cb8ea891631_kr_insurance_repair_v1";

export const WDDHF0CB8EA891631_VIN = "WDDHF0CB8EA891631";

type ClaimRow = {
  date: string;
  type: string;
  lossAmount: number;
  partCost: number | null;
  laborCost: number | null;
  paintingCost: number | null;
  description: string | null;
};

/** Correct Carstat KR insurance events for this VIN (estimates + paid). */
export const WDDHF0CB8EA891631_CORRECT_CLAIMS: ClaimRow[] = [
  {
    date: "2022-06-28",
    type: "insurance_third_party_own_damage",
    lossAmount: 759_249,
    partCost: null,
    laborCost: 444,
    paintingCost: 314,
    description: "Estimated repair cost 759,249 KRW",
  },
  {
    date: "2021-09-26",
    type: "insurance_third_party_own_damage",
    lossAmount: 1_174_000,
    partCost: null,
    laborCost: 288,
    paintingCost: 886,
    description:
      "Estimated repair cost 1,174,000 KRW · Door (Rear | Automatic Door) (Sheet Metal); Door (Front Right | Automatic Door) (Sheet Metal)",
  },
  {
    date: "2021-09-26",
    type: "insurance_third_party",
    lossAmount: 599_869,
    partCost: 407,
    laborCost: 60,
    paintingCost: 131,
    description: "Estimated repair cost 599,869 KRW",
  },
  {
    date: "2019-07-23",
    type: "insurance_third_party_own_damage",
    lossAmount: 761_750,
    partCost: null,
    laborCost: 181,
    paintingCost: 580,
    description: "Estimated repair cost 761,750 KRW",
  },
  {
    date: "2016-02-11",
    type: "insurance_own_damage",
    lossAmount: 4_653_836,
    partCost: 3,
    laborCost: 807,
    paintingCost: 757,
    description: "Estimated repair cost 4,653,836 KRW",
  },
  {
    date: "2016-02-11",
    type: "insurance_third_party",
    lossAmount: 4_500_000,
    partCost: null,
    laborCost: null,
    paintingCost: null,
    description: "Estimated repair cost 4,500,000 KRW",
  },
  {
    date: "2015-02-08",
    type: "insurance_own_damage",
    lossAmount: 1_954_000,
    partCost: null,
    laborCost: null,
    paintingCost: null,
    description: "Paid 1,954,000 KRW",
  },
  {
    date: "2014-07-28",
    type: "insurance_own_damage",
    lossAmount: 1_267_820,
    partCost: 56,
    laborCost: 462,
    paintingCost: 748,
    description: "Estimated repair cost 1,267,820 KRW",
  },
];

const KR_INSURANCE_DATES = new Set(WDDHF0CB8EA891631_CORRECT_CLAIMS.map((c) => c.date));

function severityKrw(amount: number): string | null {
  return inferAccidentSeverityFromLossAmount(amount, { amountCurrency: "KRW" });
}

function claimToAccident(claim: ClaimRow): Record<string, unknown> {
  return {
    date: claim.date,
    description: claim.description ?? "Korean insurance accident",
    type: "insurance",
    lossAmount: claim.lossAmount,
    partCost: claim.partCost,
    laborCost: claim.laborCost,
    paintingCost: claim.paintingCost,
    currency: "KRW",
    country: "KR",
    severity: severityKrw(claim.lossAmount),
  };
}

function isKoreanInsuranceAccident(row: unknown): boolean {
  if (!row || typeof row !== "object" || Array.isArray(row)) return false;
  const a = row as Record<string, unknown>;
  const date = typeof a.date === "string" ? a.date.slice(0, 10) : "";
  if (date && KR_INSURANCE_DATES.has(date)) return true;
  if (String(a.type ?? "").toLowerCase() === "insurance" && /^KR$/i.test(String(a.country ?? ""))) {
    return true;
  }
  if (/korean insurance/i.test(String(a.description ?? ""))) return true;
  return false;
}

function ensureSheetMetalExtras(
  extras: Array<Record<string, unknown>>,
): Array<Record<string, unknown>> {
  const doors =
    "Door (Rear | Automatic Door) (Sheet Metal); Door (Front Right | Automatic Door) (Sheet Metal)";
  const key = "kr_parts_sheet_metal";
  const idx = extras.findIndex((e) => String(e.key ?? "") === key);
  if (idx >= 0) {
    const prev = String(extras[idx]!.value ?? "");
    if (/Door \(Rear/i.test(prev) && /Door \(Front Right/i.test(prev)) return extras;
    const next = extras.slice();
    next[idx] = {
      ...extras[idx]!,
      key,
      label: "Sheet metal",
      value: prev ? `${prev}; ${doors}` : doors,
      observedAt: "2021-09-26",
    };
    return next;
  }
  return [
    ...extras,
    {
      key,
      label: "Sheet metal",
      value: doors,
      observedAt: "2021-09-26",
    },
  ];
}

export type WddKrInsuranceRepairResult = {
  changed: boolean;
  data: Record<string, unknown>;
  claimsBefore: number;
  claimsAfter: number;
  accidentsReplaced: number;
};

/**
 * Replace wrong KR insurance claims/accidents on a stored report body.
 * Leaves non-insurance accidents intact.
 */
export function repairWddhf0cb8ea891631KrInsurance(
  input: Record<string, unknown>,
): WddKrInsuranceRepairResult {
  const claimsBefore = Array.isArray(input.insuranceClaims) ? input.insuranceClaims.length : 0;
  const prevAccidents = Array.isArray(input.accidents) ? input.accidents : [];
  const keptAccidents = prevAccidents.filter((a) => !isKoreanInsuranceAccident(a));
  const removed = prevAccidents.length - keptAccidents.length;

  const nextClaims = WDDHF0CB8EA891631_CORRECT_CLAIMS.map((c) => ({ ...c }));
  const nextInsuranceAccidents = WDDHF0CB8EA891631_CORRECT_CLAIMS.map(claimToAccident);
  const nextAccidents = [...keptAccidents, ...nextInsuranceAccidents];

  const extrasRaw = Array.isArray(input.vehicleExtras) ? input.vehicleExtras : [];
  const extras = extrasRaw
    .filter((e): e is Record<string, unknown> => !!e && typeof e === "object" && !Array.isArray(e))
    .map((e) => ({ ...e }));
  const nextExtras = ensureSheetMetalExtras(extras);

  // Fingerprint: if claims already match corrected loss amounts, skip write.
  const existingClaims = Array.isArray(input.insuranceClaims) ? input.insuranceClaims : [];
  const existingAmounts = existingClaims
    .map((c) => {
      if (!c || typeof c !== "object" || Array.isArray(c)) return null;
      const row = c as Record<string, unknown>;
      return `${String(row.date ?? "").slice(0, 10)}|${row.type ?? ""}|${row.lossAmount ?? ""}`;
    })
    .filter(Boolean)
    .sort()
    .join(";");
  const correctedAmounts = nextClaims
    .map((c) => `${c.date}|${c.type}|${c.lossAmount}`)
    .sort()
    .join(";");

  if (existingAmounts === correctedAmounts && removed === nextInsuranceAccidents.length) {
    return {
      changed: false,
      data: input,
      claimsBefore,
      claimsAfter: nextClaims.length,
      accidentsReplaced: 0,
    };
  }

  return {
    changed: true,
    data: {
      ...input,
      insuranceClaims: nextClaims,
      accidents: nextAccidents,
      accidentCount: nextAccidents.length,
      vehicleExtras: nextExtras,
    },
    claimsBefore,
    claimsAfter: nextClaims.length,
    accidentsReplaced: removed,
  };
}
