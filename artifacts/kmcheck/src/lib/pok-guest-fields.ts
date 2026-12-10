import { parseUserCountryCode } from "@/lib/user-countries";

/** Hidden unless US/CA billing extras are open. */
const POK_BILLING_EXTRA_RE =
  /^(indirizzo|adresa|address|stato\/provincia|shteti\/provinca|state\/province|stato|provinca|state|città|qyteti|city|cap|zip(?: code)?|kodi postar|telefono|phone|telefoni)$/i;

const POK_ADD_BILLING_RE = /^(add billing|aggiungi|shto informacion)/i;

const POK_EMPTY_FORM = {
  cardNumber: "",
  email: "",
  expiration: "",
  securityCode: "",
  holdersName: "",
  countryCode: "",
  address1: "",
  locality: "",
  administrativeArea: "",
  postalCode: "",
  phoneNumber: "",
} as const;

export type PokPaymentInitialState = {
  cardNumber: string;
  email: string;
  expiration: string;
  securityCode: string;
  holdersName: string;
  countryCode: string;
  address1: string;
  locality: string;
  administrativeArea: string;
  postalCode: string;
  phoneNumber: string;
};

export type PokGuestFieldSyncState = {
  billingClickAttempted: boolean;
};

export function pokPrefillCountryCode(profileCountry: string | null | undefined): string | undefined {
  return parseUserCountryCode(profileCountry) ?? undefined;
}

/**
 * Full POK PaymentFormData. The SDK does `initialState || defaults` (no merge),
 * so a partial object would leave card/country fields as undefined.
 */
export function buildPokPaymentInitialState(input: {
  email?: string | null;
  name?: string | null;
  countryCode?: string | null;
}): PokPaymentInitialState {
  const email = input.email?.trim() || "";
  const countryCode = pokPrefillCountryCode(input.countryCode) ?? "";
  const fromEmail = email.includes("@")
    ? email.split("@")[0]!.replace(/[._+]/g, " ").trim()
    : "";
  const holdersName = input.name?.trim() || fromEmail || "Cardholder";
  return {
    ...POK_EMPTY_FORM,
    email,
    holdersName,
    countryCode,
  };
}

/** POK requires State/Province + ZIP (and shows address extras) for US or CA. */
export function pokCountryRequiresBillingExtras(countryCode: string | null | undefined): boolean {
  const code = (countryCode ?? "").trim().toUpperCase();
  return code === "US" || code === "CA";
}

export function pokFieldLabel(text: string): string {
  return text.replace(/\*/g, " ").replace(/\s+/g, " ").trim();
}

export function isPokCountryFieldLabel(label: string): boolean {
  return /^(paese|shteti|country)$/i.test(label);
}

export function isPokRequiredUsCaFieldLabel(label: string): boolean {
  return /^(stato\/provincia|shteti\/provinca|state\/province|stato|provinca|state|cap|zip(?: code)?|kodi postar)$/i.test(label);
}

export function isPokUsCaBillingExtraLabel(label: string): boolean {
  return POK_BILLING_EXTRA_RE.test(label);
}

export function shouldHidePokOptionalField(label: string): boolean {
  if (!label) return false;
  if (isPokCountryFieldLabel(label)) return false;
  return POK_ADD_BILLING_RE.test(label);
}

export function pokBillingExtrasVisible(root: HTMLElement): boolean {
  for (const el of root.querySelectorAll(".pok-payment-label")) {
    if (isPokRequiredUsCaFieldLabel(pokFieldLabel(el.textContent ?? ""))) return true;
  }
  return false;
}

/**
 * POK wraps each `.pok-payment-relative` in an extra `<div>`. City + ZIP sit in a
 * 2-col grid of those wrappers — hiding only the inner field leaves an empty left cell
 * and parks ZIP on the right.
 */
function pokFieldHideTarget(row: HTMLElement): HTMLElement {
  const parent = row.parentElement;
  if (
    parent instanceof HTMLElement &&
    parent.parentElement?.classList.contains("pok-payment-input-row")
  ) {
    return parent;
  }
  return row;
}

function hideOne(el: HTMLElement): void {
  if (el.getAttribute("data-kmcheck-pok-hidden") === "1") return;
  el.style.display = "none";
  el.setAttribute("data-kmcheck-pok-hidden", "1");
}

function revealOne(el: HTMLElement): void {
  if (el.getAttribute("data-kmcheck-pok-hidden") !== "1") return;
  el.style.display = "";
  el.removeAttribute("data-kmcheck-pok-hidden");
}

function hidePokRow(row: HTMLElement): void {
  const target = pokFieldHideTarget(row);
  hideOne(target);
  if (target !== row) hideOne(row);
}

function revealPokRow(row: HTMLElement): void {
  const target = pokFieldHideTarget(row);
  revealOne(target);
  if (target !== row) revealOne(row);
}

function isPokChromeRow(row: HTMLElement): boolean {
  return !!row.closest(
    ".pok-payment-options, .pok-payment-modal, .pok-payment-modal-backdrop, .pok-payment-info-container",
  );
}

/**
 * POK starts "Add billing info" collapsed. Prefilling US/CA does not open it, and the
 * checkbox is then disabled — click it once (never twice: that would close it again).
 * User picks of US/CA are handled by the SDK itself.
 */
export function openPokUsCaBillingIfNeeded(
  root: HTMLElement,
  prefillCountry: string | undefined,
  clickAttempted: boolean,
): boolean {
  if (clickAttempted || !pokCountryRequiresBillingExtras(prefillCountry)) return false;
  const box = root.querySelector<HTMLInputElement>("#addBillingCheckbox");
  if (!box) return false;
  if (box.checked) return false;
  box.disabled = false;
  box.click();
  return true;
}

/**
 * Map POK field labels (en / it / al) → HTML autocomplete tokens so the browser
 * payment vault can suggest cards. Card PAN/CVV still never leave POK's form.
 */
export function pokAutocompleteForLabel(label: string): string | null {
  const l = pokFieldLabel(label).toLowerCase();
  if (!l) return null;
  if (/^(card number|numero di carta|numri i kart)/i.test(l) || /\bkart[eë]s?\b.*num|num.*kart/i.test(l)) {
    return "cc-number";
  }
  if (/expiration|scadenza|skadim/i.test(l)) return "cc-exp";
  if (/^(cvc|cvv|security code|codice di sicurezza|kodi i siguris)/i.test(l)) return "cc-csc";
  if (
    /name on card|nome sulla carta|emri n[eë] kart|holders?\s*name|cardholder|titolare|^name$|^nome$|^emri$/i.test(l)
  ) {
    return "cc-name";
  }
  if (/^e-?mail$/i.test(l)) return "email";
  if (isPokCountryFieldLabel(l)) return "country";
  if (/^(indirizzo|adresa|address)/i.test(l)) return "street-address";
  if (/^(città|qyteti|city)/i.test(l)) return "address-level2";
  if (/stato\/provincia|shteti\/provinca|state\/province|^(stato|provinca|state)$/i.test(l)) {
    return "address-level1";
  }
  if (/^(cap|zip(?: code)?|kodi postar)$/i.test(l)) return "postal-code";
  if (/^(telefono|phone|telefoni)$/i.test(l)) return "tel";
  return null;
}

/**
 * Enable browser card autofill on POK's inputs.
 * POK hardcodes autocomplete="off" on expiry/CVC/name (only card number uses cc-number).
 * Re-apply after their React re-renders — never read or copy card values ourselves.
 */
export function enablePokCardAutofill(root: HTMLElement): void {
  const form = root.querySelector("form");
  if (form instanceof HTMLFormElement) {
    const ac = form.getAttribute("autocomplete");
    if (!ac || ac === "off") form.setAttribute("autocomplete", "on");
  }

  root.querySelectorAll<HTMLInputElement>("input.pok-payment-input").forEach((input) => {
    if (input.type === "hidden" || input.type === "checkbox" || input.disabled) return;
    const row =
      input.closest<HTMLElement>(".pok-payment-relative")
      ?? input.closest<HTMLElement>(".pok-payment-field")
      ?? input.parentElement;
    if (!row || isPokChromeRow(row)) return;
    const label = pokFieldLabel(row.querySelector(".pok-payment-label")?.textContent ?? "");
    const token = pokAutocompleteForLabel(label);
    if (!token) return;
    if (input.getAttribute("autocomplete") !== token) {
      input.setAttribute("autocomplete", token);
    }
    // name helps Safari / Chrome group payment fields; never set for random extras.
    if (input.getAttribute("name") !== token) {
      input.setAttribute("name", token);
    }
    if ((token === "cc-number" || token === "cc-csc" || token === "cc-exp") && input.inputMode !== "numeric") {
      input.setAttribute("inputmode", "numeric");
    }
  });
}

/**
 * Country always visible. US/CA extras (address, state, ZIP, city, phone) stay open
 * while POK has expanded billing; they hide again when billing collapses.
 */
export function syncPokGuestVisibleFields(
  root: HTMLElement,
  prefillCountry: string | undefined,
  state: PokGuestFieldSyncState,
): PokGuestFieldSyncState {
  const extrasVisible = pokBillingExtrasVisible(root);
  const box = root.querySelector<HTMLInputElement>("#addBillingCheckbox");
  const extrasOpen = extrasVisible || !!box?.checked;
  let billingClickAttempted = state.billingClickAttempted || extrasOpen;

  if (!extrasOpen) {
    if (openPokUsCaBillingIfNeeded(root, prefillCountry, billingClickAttempted)) {
      billingClickAttempted = true;
    }
  }

  root.querySelectorAll<HTMLElement>(".pok-payment-relative").forEach((row) => {
    if (isPokChromeRow(row)) return;
    const label = pokFieldLabel(row.querySelector(".pok-payment-label")?.textContent ?? "");
    if (!label) return;
    if (isPokCountryFieldLabel(label)) {
      revealPokRow(row);
      return;
    }
    if (isPokUsCaBillingExtraLabel(label)) {
      if (extrasOpen) revealPokRow(row);
      else hidePokRow(row);
      return;
    }
    if (shouldHidePokOptionalField(label)) hidePokRow(row);
  });

  const billingRaw =
    box?.closest(".pok-payment-checkbox-container")
    ?? root.querySelector(".pok-payment-checkbox-container");
  const billing = billingRaw instanceof HTMLElement ? billingRaw : null;
  if (billing) {
    const wrap = billing.parentElement instanceof HTMLElement ? billing.parentElement : billing;
    hidePokRow(wrap);
  }

  // After show/hide — keep browser vault hints on visible card fields.
  enablePokCardAutofill(root);

  return { billingClickAttempted };
}
