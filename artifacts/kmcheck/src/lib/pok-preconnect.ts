/**
 * Warm TLS/DNS to POK hosts before create-pok-order / GuestCheckout mount.
 * Does not call POK APIs or change payment flow — browser connection reuse only.
 */
const POK_PRECONNECT_HOSTS = [
  "https://api.pokpay.io",
  "https://api-staging.pokpay.io",
  "https://static.pokpay.io",
] as const;

const ATTR = "data-kmcheck-pok-preconnect";

export function preconnectPokHosts(): void {
  if (typeof document === "undefined") return;
  for (const href of POK_PRECONNECT_HOSTS) {
    if (document.head.querySelector(`link[${ATTR}="${href}"]`)) continue;
    const link = document.createElement("link");
    link.rel = "preconnect";
    link.href = href;
    link.crossOrigin = "anonymous";
    link.setAttribute(ATTR, href);
    document.head.appendChild(link);

    const dns = document.createElement("link");
    dns.rel = "dns-prefetch";
    dns.href = href;
    dns.setAttribute(ATTR, `${href}-dns`);
    document.head.appendChild(dns);
  }
}
