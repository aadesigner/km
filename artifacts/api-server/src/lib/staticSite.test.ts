import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const apiRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("staticSite asset fallback", () => {
  const src = readFileSync(join(apiRoot, "lib/staticSite.ts"), "utf8");

  it("returns 404 for missing asset paths instead of SPA index.html", () => {
    expect(src).toContain("isStaticAssetRequest");
    expect(src).toMatch(/isStaticAssetRequest\(req\.path\)[\s\S]*404/);
  });

  it("returns real 404 for unknown HTML routes instead of soft-404 home", () => {
    expect(src).toContain("isKnownSpaPath");
    expect(src).toContain("sendHardNotFound");
    expect(src).toMatch(/!isKnownSpaPath\(req\.path\)/);
  });

  it("disables express.static trailing-slash redirects for sitemap URL parity", () => {
    expect(src).toMatch(/redirect:\s*false/);
  });

  it("serves English home to crawlers at apex / so kmcheck.com can be indexed", () => {
    expect(src).toContain("isCrawlerUserAgent");
    expect(src).toMatch(/req\.path === \"\/\"[\s\S]*isCrawlerUserAgent[\s\S]*sendSpaFile\(publicDir,\s*\"\/en\"/);
    expect(src).not.toMatch(/redirect\(301,\s*`\/en\$\{q\}`\)/);
  });

  it("301-redirects trailing-slash marketing URLs to the slash-free sitemap form", () => {
    expect(src).toContain("req.path.endsWith(\"/\")");
    expect(src).toMatch(/replace\(\/\\\/\+\$\/,\s*\"\"\)/);
    expect(src).toMatch(/redirect\(301,\s*`\$\{bare\}\$\{q\}`\)/);
  });

  it("injects marketing SEO meta + SSR body in SPA fallback for indexable pages", () => {
    expect(src).toContain("injectMarketingPageSeoFromPath");
  });

  it("sets Content-Language on localized HTML responses", () => {
    expect(src).toContain("applyContentLanguageHeader");
    expect(src).toContain("Content-Language");
  });

  it("mounts Apple Pay domain association before SPA fallback", () => {
    expect(src).toContain("mountApplePayDomainAssociation");
    expect(src).toContain("APPLE_PAY_DOMAIN_ASSOCIATION");
    expect(src).toContain("loadApplePayDomainAssociationBody");
    expect(src).toMatch(/mountApplePayDomainAssociation\(app,\s*publicDir\)/);
  });
});

describe("Apple Pay domain association asset", () => {
  it("is present in kmcheck public/.well-known (no extension)", () => {
    const file = join(
      apiRoot,
      "../../kmcheck/public/.well-known/apple-developer-merchantid-domain-association",
    );
    expect(existsSync(file)).toBe(true);
    const body = readFileSync(file);
    expect(body.byteLength).toBeGreaterThan(100);
    expect(body.subarray(0, 1).toString("utf8")).toBe("{");
  });

  it("validates POK JSON shape and path lock via loadApplePayDomainAssociationBody", async () => {
    const { loadApplePayDomainAssociationBody } = await import(
      "./applePayDomainAssociation.js"
    );
    const publicDir = join(apiRoot, "../../kmcheck/public");
    const loaded = loadApplePayDomainAssociationBody(publicDir);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect(loaded.body.byteLength).toBeGreaterThan(100);
    const json = JSON.parse(loaded.body.toString("utf8")) as {
      pspId: string;
      version: number;
      signature: string;
    };
    expect(json.pspId).toMatch(/^[A-F0-9]{32,128}$/i);
    expect(typeof json.version).toBe("number");
    expect(json.signature.length).toBeGreaterThanOrEqual(32);
    expect(json.pspId).not.toMatch(/[<>]/);
  });

  it("refuses malformed association payloads", async () => {
    const { loadApplePayDomainAssociationBody } = await import(
      "./applePayDomainAssociation.js"
    );
    const dir = mkdtempSync(join(tmpdir(), "apple-pay-bad-"));
    const wellKnown = join(dir, ".well-known");
    mkdirSync(wellKnown, { recursive: true });
    writeFileSync(
      join(wellKnown, "apple-developer-merchantid-domain-association"),
      "<script>alert(1)</script>",
      "utf8",
    );
    expect(loadApplePayDomainAssociationBody(dir).ok).toBe(false);

    writeFileSync(
      join(wellKnown, "apple-developer-merchantid-domain-association"),
      JSON.stringify({ pspId: "not-hex", version: 1, signature: "x".repeat(40) }),
      "utf8",
    );
    expect(loadApplePayDomainAssociationBody(dir).ok).toBe(false);
  });

  it("accepts valid association and mount uses nosniff + no redirect", async () => {
    const { loadApplePayDomainAssociationBody } = await import(
      "./applePayDomainAssociation.js"
    );
    const publicDir = mkdtempSync(join(tmpdir(), "apple-pay-ok-"));
    const wellKnown = join(publicDir, ".well-known");
    mkdirSync(wellKnown, { recursive: true });
    const payload = JSON.stringify({
      pspId: "4FD928BEA6F198AECDF0158FD196856B1CE35E388003C791EB1A2B63ECFEB827",
      version: 1,
      createdOn: 1712684008938,
      signature: "a".repeat(64),
    });
    writeFileSync(
      join(wellKnown, "apple-developer-merchantid-domain-association"),
      payload,
      "utf8",
    );
    const loaded = loadApplePayDomainAssociationBody(publicDir);
    expect(loaded.ok).toBe(true);
    if (loaded.ok) expect(loaded.body.toString("utf8")).toBe(payload);

    const src = readFileSync(join(apiRoot, "lib/staticSite.ts"), "utf8");
    expect(src).toContain('X-Content-Type-Options", "nosniff"');
    expect(src).toContain("loadApplePayDomainAssociationBody");
    expect(src).toMatch(/Apple forbids redirects/);
  });
});

describe("trailing-slash sitemap parity (express.static + dir index)", () => {
  let publicDir = "";
  let server: Server;
  let baseUrl = "";

  beforeAll(async () => {
    publicDir = mkdtempSync(join(tmpdir(), "kmcheck-static-"));
    const pricingDir = join(publicDir, "en", "pricing");
    mkdirSync(pricingDir, { recursive: true });
    writeFileSync(join(pricingDir, "index.html"), "<!doctype html><title>pricing</title>", "utf8");

    const app = express();
    app.use(
      express.static(publicDir, {
        index: false,
        redirect: false,
      }),
    );
    app.get(/.*/, (req, res) => {
      const safe = req.path.replace(/\/+$/, "") || "/";
      const withIndex = join(publicDir, safe, "index.html");
      if (existsSync(withIndex) && statSync(withIndex).isFile()) {
        res.type("html").sendFile(withIndex);
        return;
      }
      res.status(404).end();
    });

    server = createServer(app);
    baseUrl = await new Promise<string>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        if (!addr || typeof addr === "string") throw new Error("no listen address");
        resolve(`http://127.0.0.1:${addr.port}`);
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    rmSync(publicDir, { recursive: true, force: true });
  });

  it("serves prerendered page at sitemap URL without trailing-slash 301", async () => {
    const res = await fetch(`${baseUrl}/en/pricing`, { redirect: "manual" });
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    const body = await res.text();
    expect(body).toContain("<title>pricing</title>");
  });
});
