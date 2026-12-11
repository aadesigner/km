import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.DATABASE_URL = process.env.DATABASE_URL ?? "postgres://localhost:5432/kmcheck_test";
});

import {
  assertAllowedUsaReportUrl,
  needsUsaBrandSanitizeRefresh,
  redactCarstatUsaDataForClient,
  refreshUsaReportBrandSanitize,
  sanitizeUsaReportHtml,
  USA_BRAND_SANITIZE_VERSION,
} from "./carstatUsaReportSanitize.js";

describe("carstatUsaReportSanitize", () => {
  it("redacts upstream URLs from client payloads", () => {
    const out = redactCarstatUsaDataForClient({
      dataSource: "carstat_usa",
      pdfReport: {
        type: "carfax",
        pdfUrl: null,
        htmlUrl: "https://report-cars.b-cdn.net/reports/carfax/x.html",
        vehicle: "HONDA",
        fetchedAt: "2026-01-01T00:00:00.000Z",
      },
    });
    const pr = out.pdfReport as Record<string, unknown>;
    expect(pr.htmlUrl).toBeNull();
    expect(pr.pdfUrl).toBeNull();
    expect(pr.hasHtml).toBe(true);
    expect(pr.hasPdf).toBe(false);
    expect(pr.type).toBe("document");
    expect(String(pr.type)).not.toMatch(/carfax|autocheck/i);
  });

  it("keeps hasHtml after a second redact (URLs already null)", () => {
    const once = redactCarstatUsaDataForClient({
      dataSource: "carstat_usa",
      pdfReport: {
        type: "carfax",
        htmlUrl: "https://report-cars.b-cdn.net/reports/carfax/x.html",
      },
    });
    const twice = redactCarstatUsaDataForClient(once);
    expect((twice.pdfReport as { hasHtml?: boolean }).hasHtml).toBe(true);
  });

  it("allows known report CDN hosts only", () => {
    expect(() => assertAllowedUsaReportUrl("https://report-cars.b-cdn.net/a.html")).not.toThrow();
    expect(() => assertAllowedUsaReportUrl("https://storage.beget.cloud/a.html")).not.toThrow();
    expect(() => assertAllowedUsaReportUrl("https://evil.example/a.html")).toThrow();
  });

  it("sanitizes HTML title, injects brand hide, and neuters carfax links", () => {
    const html = `<!DOCTYPE html><html><head>
      <meta http-equiv="Content-Security-Policy" content="frame-ancestors 'none'">
      <meta http-equiv="X-Frame-Options" content="DENY">
      <title>CARFAX Vehicle History</title>
      <link rel="stylesheet" href="https://static.carfax.com/app.css">
    </head><body>
      <img src="https://vhrjs.s3.us-east-1.amazonaws.com/CarfaxLogo.svg" alt="CARFAX">
      <a href="https://www.carfax.com/company/about">about</a>
      <div class="carfax-report-section"><p>Accident history</p></div>
      <img src="https://report-cars.b-cdn.net/reports/carfax/photos/damage-1.jpg" alt="Damage photo">
    </body></html>`;
    const out = sanitizeUsaReportHtml(html);
    expect(out).toContain("<title>Vehicle history report</title>");
    expect(out).toContain("km-usa-brand-hide");
    expect(out).toContain(`data-km-brand-v="${USA_BRAND_SANITIZE_VERSION}"`);
    expect(out).toContain('href="#"');
    expect(out).not.toContain("https://www.carfax.com/company/about");
    expect(out).not.toContain("frame-ancestors");
    expect(out).not.toContain("X-Frame-Options");
    // Brand <img> stripped server-side (not left for CSS-only hide).
    expect(out).not.toMatch(/<img[^>]*CarfaxLogo/i);
    expect(out).not.toMatch(/<img[^>]*alt=["']CARFAX["']/i);
    // Structural Carfax class names + content photos must survive (old rules blanked reports).
    expect(out).toContain('class="carfax-report-section"');
    expect(out).toContain("Accident history");
    expect(out).toContain("damage-1.jpg");
    // Stylesheet asset URLs must survive (report would otherwise blank / CSP-block).
    expect(out).toContain("https://static.carfax.com/app.css");
    expect(out).toContain("km-usa-brand-guard");
  });

  it("refreshes legacy over-aggressive brand hide on cached HTML", () => {
    const legacy = `<!DOCTYPE html><html><head>
      <style id="km-usa-brand-hide">[class*="carfax" i]{display:none!important}</style>
      <script id="km-usa-brand-guard">/* old */</script>
    </head><body><div class="carfax-report-section">Keep me</div></body></html>`;
    expect(needsUsaBrandSanitizeRefresh(legacy)).toBe(true);
    const out = refreshUsaReportBrandSanitize(legacy);
    expect(out).not.toContain('[class*="carfax" i]{display:none');
    expect(out).toContain(`data-km-brand-v="${USA_BRAND_SANITIZE_VERSION}"`);
    expect(out).toContain("carfax-report-section");
    expect(needsUsaBrandSanitizeRefresh(out)).toBe(false);
  });
});
