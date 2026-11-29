/** Detect taxi / rental commercial-use flags from report payload + Korean extras. */

type ExtraLike = {
  key?: string | null;
  label?: string | null;
  value?: string | null;
};

const RENTAL_OR_TAXI_ID =
  /rental_use|has_rent_use|\btaxi\b|^rent$|kr_usage_(rent|rental|taxi)/i;

const RENTAL_OR_TAXI_LABEL =
  /\b(rental|taxi|rent\s*use|rental\s*use)\b|택시|렌트|대여|렌터카/i;

const PRESENT_VALUE = /^(yes|true|present|1|y)$/i;

function extraLooksPositive(extra: ExtraLike): boolean {
  const value = (extra.value ?? "").trim();
  if (!value) return false;
  if (PRESENT_VALUE.test(value)) return true;
  // Some dumps store Korean yes tokens
  if (/^(예|있음|유)$/i.test(value)) return true;
  return false;
}

function extraIsTaxiOrRental(extra: ExtraLike): boolean {
  const key = `${extra.key ?? ""} ${extra.label ?? ""}`.trim();
  if (!key) return false;
  return RENTAL_OR_TAXI_ID.test(key) || RENTAL_OR_TAXI_LABEL.test(key);
}

/** True when the report flags taxi and/or rental commercial use. */
export function hasTaxiOrRentalUse(
  isTaxi: boolean | null | undefined,
  extras?: ExtraLike[] | null,
): boolean {
  if (isTaxi === true) return true;
  if (!Array.isArray(extras) || extras.length === 0) return false;
  return extras.some((extra) => extraIsTaxiOrRental(extra) && extraLooksPositive(extra));
}
