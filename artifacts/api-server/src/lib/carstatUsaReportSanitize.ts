/**
 * Redact / sanitize Carstat USA report payloads for customer delivery.
 * Never expose upstream PDF/HTML URLs to the browser; strip provider branding where possible.
 *
 * IMPORTANT: Brand hiding must target logos / outbound links only.
 * Never hide structural nodes via [class*="carfax"] — Carfax HTML uses brand tokens
 * throughout the document tree and that blanks the whole report.
 */

const PROVIDER_HOST_RE =
  /(?:^|\.)(?:carfax\.com|carfax\.io|carfaxonline\.com|carstat\.dev|import-motor\.com|report-cars\.b-cdn\.net|b-cdn\.net|reportdelivery\.production\.aws\.carfax\.io|vhrjs\.s3\.|storage\.beget\.cloud)$/i;

/** Hosts we will fetch for HTML/PDF proxy (SSRF allowlist). */
const ALLOWED_REPORT_HOST_SUFFIXES = [
  "report-cars.b-cdn.net",
  "b-cdn.net",
  "carstat.dev",
  "api.carstat.dev",
  // Seen on older Carstat mirrors / CDN fallthrough (still SSRF-scoped).
  "storage.beget.cloud",
  "import-motor.com",
];

export function assertAllowedUsaReportUrl(url: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Invalid report URL");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("Report URL must be HTTPS");
  }
  const host = parsed.hostname.toLowerCase();
  const ok = ALLOWED_REPORT_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`),
  );
  if (!ok) {
    throw new Error(`Report host not allowed: ${host}`);
  }
  return parsed;
}

export type ClientUsaPdfReport = {
  type: string;
  vehicle: string | null;
  fetchedAt: string | null;
  hasPdf: boolean;
  hasHtml: boolean;
  /** Always null for clients — use /pdf-proxy or /html-proxy. */
  pdfUrl: null;
  htmlUrl: null;
};

/** Strip upstream URLs from lookup data before sending to the browser. */
export function redactCarstatUsaDataForClient(
  data: Record<string, unknown>,
): Record<string, unknown> {
  if (data.dataSource !== "carstat_usa") return data;
  const pr = data.pdfReport;
  if (!pr || typeof pr !== "object" || Array.isArray(pr)) return data;
  const p = pr as Record<string, unknown>;
  const pdfUrl = typeof p.pdfUrl === "string" ? p.pdfUrl.trim() : "";
  const htmlUrl = typeof p.htmlUrl === "string" ? p.htmlUrl.trim() : "";
  // Preserve flags if a prior redact already nulled URLs (never wipe hasHtml on double-redact).
  const redacted: ClientUsaPdfReport = {
    // Opaque — never leak carfax/autocheck product names to the browser.
    type: "document",
    vehicle: typeof p.vehicle === "string" ? p.vehicle : null,
    fetchedAt: typeof p.fetchedAt === "string" ? p.fetchedAt : null,
    hasPdf: !!pdfUrl || p.hasPdf === true,
    hasHtml: !!htmlUrl || p.hasHtml === true,
    pdfUrl: null,
    htmlUrl: null,
  };
  return { ...data, pdfReport: redacted };
}

/** Bump when brand-hide rules change so cached snapshots get a live CSS/JS refresh. */
export const USA_BRAND_SANITIZE_VERSION = 2;

const BRAND_HIDE_CSS = `
<style id="km-usa-brand-hide" data-km-brand-v="${USA_BRAND_SANITIZE_VERSION}">
  /* Logos / nav only — do not hide structural nodes by brand class substring. */
  img[alt="CARFAX" i],
  img[alt="Carfax" i],
  img[alt="AutoCheck" i],
  img[alt="Experian" i],
  img[alt*="CARFAX logo" i],
  img[alt*="Carfax logo" i],
  img[alt*="AutoCheck logo" i],
  img[src*="CarfaxLogo" i],
  img[src*="carfaxlogo" i],
  img[src*="CarfoxLogo" i],
  img[src*="carfoxlogo" i],
  img[src*="car-fox" i],
  img[src*="car_fox" i],
  img[src*="fox-logo" i],
  img[src*="foxlogo" i],
  img[src*="AutoCheckLogo" i],
  img[src*="autochecklogo" i],
  img[src*="autocheck-logo" i],
  img[src*="ExperianLogo" i],
  svg[aria-label="CARFAX" i],
  svg[aria-label="Carfax" i],
  svg[aria-label="AutoCheck" i],
  svg[aria-label*="CARFAX logo" i],
  svg[aria-label*="AutoCheck logo" i],
  img.section-header-logo,
  img.advantage-dealer-logo,
  img.headerRowIcon,
  img.header-logo,
  img.brand-logo,
  img.report-logo,
  #summary-section-title-logo,
  .about-carfax,
  .carfax-logo,
  .autocheck-logo,
  .facebook-link,
  .twitter-link,
  .desktop-damage-detail-full-fox,
  .mobile-damage-detail-fox,
  .detail-record-xperts-fox,
  a[href*="carfax.com" i],
  a[href*="carfax.io" i],
  a[href*="carfaxonline.com" i],
  a[href*="autocheck.com" i],
  a[href*="carstat.dev" i],
  a[href*="experian.com" i] {
    display: none !important;
    visibility: hidden !important;
    width: 0 !important;
    height: 0 !important;
    max-width: 0 !important;
    max-height: 0 !important;
    overflow: hidden !important;
    opacity: 0 !important;
    pointer-events: none !important;
  }
</style>
`;

const BRAND_GUARD_JS = `
<script id="km-usa-brand-guard" data-km-brand-v="${USA_BRAND_SANITIZE_VERSION}">
(function () {
  var LOGO_SRC_RE = /CarfaxLogo|carfaxlogo|CarfoxLogo|carfoxlogo|car-fox|car_fox|fox-logo|foxlogo|AutoCheckLogo|autochecklogo|autocheck-logo|ExperianLogo|experianlogo/i;
  var LOGO_ALT_RE = /^(CARFAX|Carfax|AutoCheck|Experian)$|CARFAX\\s*logo|Carfax\\s*logo|AutoCheck\\s*logo|Experian\\s*logo/i;
  var LOGO_CLASS_RE = /section-header-logo|advantage-dealer-logo|headerRowIcon|header-logo|brand-logo|report-logo|carfax-logo|autocheck-logo|about-carfax|damage-detail.*fox|xperts-fox/i;
  function isProviderNavUrl(href) {
    if (!href) return false;
    try {
      var u = new URL(href, window.location.href);
      if (u.protocol !== "http:" && u.protocol !== "https:") return false;
      return /(?:^|\\.)(?:carfax\\.com|carfax\\.io|carfaxonline\\.com|autocheck\\.com|carstat\\.dev|experian\\.com)$/i.test(u.hostname);
    } catch (e) {
      return false;
    }
  }
  function hideEl(el) {
    el.style.setProperty("display", "none", "important");
    el.style.setProperty("visibility", "hidden", "important");
    el.style.setProperty("opacity", "0", "important");
    el.style.setProperty("width", "0", "important");
    el.style.setProperty("height", "0", "important");
    el.setAttribute("aria-hidden", "true");
  }
  function hideBrandNode(node) {
    if (!node || node.nodeType !== 1) return;
    var el = node;
    var tag = (el.tagName || "").toLowerCase();
    var src = el.getAttribute && (el.getAttribute("src") || el.getAttribute("data-src") || "") || "";
    var alt = el.getAttribute && (el.getAttribute("alt") || el.getAttribute("aria-label") || el.getAttribute("title") || "") || "";
    var cls = (typeof el.className === "string" ? el.className : (el.className && el.className.baseVal) || "") || "";
    var id = el.id || "";
    if (tag === "img" || tag === "svg" || tag === "picture" || tag === "source") {
      var logoHit = LOGO_SRC_RE.test(src) || LOGO_ALT_RE.test(alt) || LOGO_CLASS_RE.test(cls + " " + id);
      if (logoHit) {
        hideEl(el);
        if (tag === "img") {
          try { el.removeAttribute("src"); el.removeAttribute("srcset"); el.removeAttribute("data-src"); } catch (e) { /* ignore */ }
        }
      }
      return;
    }
    if (tag === "a" && isProviderNavUrl(el.getAttribute("href") || "")) {
      hideEl(el);
      return;
    }
    // Dedicated logo chrome only — never hide div/section/header for brand class tokens.
    if (LOGO_CLASS_RE.test(cls) || /^(summary-section-title-logo)$/i.test(id)) {
      hideEl(el);
    }
  }
  function scrub(root) {
    if (!root || !root.querySelectorAll) return;
    var nodes = root.querySelectorAll("img,svg,picture,source,a.carfax-logo,a.autocheck-logo,.carfax-logo,.autocheck-logo,.about-carfax,.desktop-damage-detail-full-fox,.mobile-damage-detail-fox,.detail-record-xperts-fox,#summary-section-title-logo,img.section-header-logo,img.advantage-dealer-logo,img.headerRowIcon,img.header-logo,img.brand-logo,img.report-logo");
    for (var i = 0; i < nodes.length; i++) hideBrandNode(nodes[i]);
  }
  function boot() {
    scrub(document);
    try {
      var obs = new MutationObserver(function (mutations) {
        for (var i = 0; i < mutations.length; i++) {
          var m = mutations[i];
          if (m.type === "childList") {
            for (var j = 0; j < m.addedNodes.length; j++) {
              var n = m.addedNodes[j];
              hideBrandNode(n);
              if (n && n.querySelectorAll) scrub(n);
            }
          } else if (m.type === "attributes") {
            hideBrandNode(m.target);
          }
        }
      });
      obs.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["src", "srcset", "data-src", "alt", "class", "id", "href", "title", "aria-label"],
      });
    } catch (e) { /* ignore */ }
    setTimeout(function () { scrub(document); }, 250);
    setTimeout(function () { scrub(document); }, 1500);
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a") : null;
    if (!a) return;
    var href = a.getAttribute("href") || "";
    if (isProviderNavUrl(href) || /^https?:/i.test(href)) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
  document.addEventListener("auxclick", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a") : null;
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
  }, true);
})();
</script>
`;

/** Strip previously injected brand CSS/JS (any version) and inject the current rules. */
export function refreshUsaReportBrandSanitize(html: string): string {
  let out = html
    .replace(/<style\b[^>]*\bid=["']km-usa-brand-hide["'][^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<script\b[^>]*\bid=["']km-usa-brand-guard["'][^>]*>[\s\S]*?<\/script>/gi, "");

  if (/<\/head>/i.test(out)) {
    out = out.replace(/<\/head>/i, `${BRAND_HIDE_CSS}${BRAND_GUARD_JS}</head>`);
  } else {
    out = `${BRAND_HIDE_CSS}${BRAND_GUARD_JS}${out}`;
  }
  return out;
}

/** True when cached HTML still carries an older (over-aggressive) brand hide. */
export function needsUsaBrandSanitizeRefresh(html: string): boolean {
  const m = html.match(/id=["']km-usa-brand-hide["'][^>]*data-km-brand-v=["'](\d+)["']/i)
    ?? html.match(/data-km-brand-v=["'](\d+)["'][^>]*id=["']km-usa-brand-hide["']/i);
  if (!m) {
    // Legacy inject without version — always refresh.
    return /id=["']km-usa-brand-hide["']/i.test(html) || /id=["']km-usa-brand-guard["']/i.test(html);
  }
  return Number(m[1]) < USA_BRAND_SANITIZE_VERSION;
}

/** Fetch-ready HTML: hide brand marks, neutralize outbound provider links, generic title. */
export function sanitizeUsaReportHtml(html: string): string {
  let out = html;

  out = out.replace(/<title[^>]*>[\s\S]*?<\/title>/i, "<title>Vehicle history report</title>");

  // Provider HTML often ships CSP / XFO metas → Chrome "This content is blocked" inside our iframe.
  out = out.replace(
    /<meta\b[^>]*\bhttp-equiv\s*=\s*["']?(?:Content-Security-Policy|X-Frame-Options)["']?[^>]*>/gi,
    "",
  );

  // Hard-remove clear logo images only — never strip content photos on carfax CDN paths.
  out = out.replace(
    /<img\b[^>]*(?:src|data-src)\s*=\s*["'][^"']*(?:CarfaxLogo|carfaxlogo|CarfoxLogo|fox-logo|foxlogo|AutoCheckLogo|autocheck-logo|ExperianLogo)[^"']*["'][^>]*>/gi,
    "",
  );
  out = out.replace(
    /<img\b[^>]*alt\s*=\s*["'](?:CARFAX|Carfax|AutoCheck|Experian|(?:CARFAX|Carfax|AutoCheck|Experian)\s+logo)["'][^>]*>/gi,
    "",
  );
  out = out.replace(
    /<img\b[^>]*(?:class|id)\s*=\s*["'][^"']*(?:section-header-logo|advantage-dealer-logo|headerRowIcon|header-logo|brand-logo|report-logo|summary-section-title-logo|carfax-logo|autocheck-logo)[^"']*["'][^>]*>/gi,
    "",
  );
  out = out.replace(
    /<svg\b[^>]*(?:aria-label|title)\s*=\s*["'](?:CARFAX|Carfax|AutoCheck|Experian|(?:CARFAX|Carfax|AutoCheck)\s+logo)["'][^>]*>[\s\S]*?<\/svg>/gi,
    "",
  );

  // Neutralize navigation <a href> only — never rewrite script/link/img asset URLs or the report blanks out.
  out = out.replace(
    /(<a\b[^>]*\bhref\s*=\s*)(["'])(https?:\/\/[^"']+)\2/gi,
    (full, prefix: string, quote: string, href: string) => {
      try {
        const host = new URL(href).hostname.toLowerCase();
        if (PROVIDER_HOST_RE.test(host) || /carfax|carstat|autocheck/i.test(href)) {
          return `${prefix}${quote}#${quote} rel="nofollow noopener" onclick="return false;"`;
        }
      } catch {
        /* keep */
      }
      // Block any remaining absolute navigation from the framed report.
      if (/^https?:\/\//i.test(href)) {
        return `${prefix}${quote}#${quote} rel="nofollow noopener" onclick="return false;"`;
      }
      return full;
    },
  );

  return refreshUsaReportBrandSanitize(out);
}

export function isProviderReportHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return ALLOWED_REPORT_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`),
  );
}
