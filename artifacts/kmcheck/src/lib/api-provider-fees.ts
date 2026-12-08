/**
 * Estimated Carstat / VHR API costs (EUR) for admin profit display.
 * Keep in sync with artifacts/api-server/src/lib/api-provider-fees.ts
 */

export const API_FEE_CARSTAT_LOCAL_EUR = 0.5;
export const API_FEE_CARSTAT_USA_EUR = 1.0;
export const API_FEE_VHR_DEFAULT_EUR = 0.5;
export const API_FEE_VHR_KOREAN_INSURANCE_EUR = 2.5;

export const API_FEE_FOOTNOTE =
  "API: Carstat €0.50 · USA €1 · VHR €0.50/source · KR insurance €2.50 (est.)";

export function roundMoneyCents(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function estimateNetProfitEur(input: {
  amount: number;
  processorFeeEur: number;
  apiFeeEur: number;
}): number {
  const amount = Number(input.amount) || 0;
  if (!(amount > 0)) return 0;
  return roundMoneyCents(
    Math.max(0, amount - (Number(input.processorFeeEur) || 0) - (Number(input.apiFeeEur) || 0)),
  );
}
