import { describe, expect, it, vi } from "vitest";
import { htmlAcquisitionCookie, isHtmlAcquisitionRequest } from "./htmlAcquisitionCookie.js";
import type { Request, Response } from "express";

function req(partial: Partial<Request> & { headers?: Request["headers"] }): Request {
  return {
    method: "GET",
    path: "/sq",
    originalUrl: "/sq/?fbclid=IgTest",
    protocol: "https",
    secure: true,
    cookies: {},
    headers: {
      host: "kmcheck.com",
      "user-agent": "Mozilla/5.0 Instagram 1.0",
      referer: "https://l.instagram.com/",
      accept: "text/html",
      ...partial.headers,
    },
    ...partial,
  } as Request;
}

function resMock() {
  const cookie = vi.fn();
  const redirect = vi.fn();
  const status = vi.fn().mockReturnThis();
  return {
    cookie,
    redirect,
    status,
    mock: { cookie, redirect, status },
  } as unknown as Response & {
    mock: {
      cookie: ReturnType<typeof vi.fn>;
      redirect: ReturnType<typeof vi.fn>;
      status: ReturnType<typeof vi.fn>;
    };
  };
}

describe("htmlAcquisitionCookie", () => {
  it("does not run on Googlebot", () => {
    expect(isHtmlAcquisitionRequest(req({
      headers: { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" },
    }))).toBe(false);
  });

  it("does not run on API or assets", () => {
    expect(isHtmlAcquisitionRequest(req({ path: "/api/payments/public-settings" }))).toBe(false);
    expect(isHtmlAcquisitionRequest(req({ path: "/assets/index.js" }))).toBe(false);
    expect(isHtmlAcquisitionRequest(req({ method: "HEAD", path: "/sq" }))).toBe(false);
  });

  it("does not set a cookie on a typed visit with no source", () => {
    const res = resMock();
    htmlAcquisitionCookie(
      req({
        originalUrl: "/en",
        headers: { host: "kmcheck.com", "user-agent": "Mozilla/5.0", accept: "text/html" },
      }),
      res,
      () => {},
    );
    expect(res.mock.cookie).not.toHaveBeenCalled();
  });

  it("sets a cookie for an Instagram landing and leaves the response body alone", () => {
    const res = resMock();
    htmlAcquisitionCookie(req({}), res, () => {});
    expect(res.mock.cookie).toHaveBeenCalledTimes(1);
    const [name, value, opts] = res.mock.cookie.mock.calls[0];
    expect(name).toBe("km_acq");
    expect(typeof value).toBe("string");
    expect(value.length).toBeLessThan(800);
    expect(opts).toMatchObject({ path: "/", sameSite: "lax", httpOnly: false, secure: true });
    // Must never 307/clean the URL — Google Ads needs gclid on the landing URL.
    expect(res.mock.redirect).not.toHaveBeenCalled();
    expect(res.mock.status).not.toHaveBeenCalled();
  });

  it("stores gclid in km_acq and does not redirect away from the landing URL", () => {
    const res = resMock();
    let nextCalled = false;
    htmlAcquisitionCookie(
      req({
        path: "/en/faq",
        originalUrl: "/en/faq?gclid=origin1&foo=1",
        headers: {
          host: "km-production-91d9.up.railway.app",
          "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0",
          accept: "text/html",
        },
      }),
      res,
      () => {
        nextCalled = true;
      },
    );
    expect(nextCalled).toBe(true);
    expect(res.mock.redirect).not.toHaveBeenCalled();
    expect(res.mock.cookie).toHaveBeenCalledTimes(1);
    const value = String(res.mock.cookie.mock.calls[0][1]);
    // Cookie is base64url JSON — must include click id for Ads attribution.
    const b64 = value.replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
    const parsed = JSON.parse(Buffer.from(b64 + pad, "base64").toString("utf8")) as {
      channel?: string;
      clickId?: string;
      clickIdType?: string;
    };
    expect(parsed.channel).toBe("google_ads");
    expect(parsed.clickId).toBe("origin1");
    expect(parsed.clickIdType).toBe("gclid");
  });
});

