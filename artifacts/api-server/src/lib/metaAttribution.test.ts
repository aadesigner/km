import { describe, expect, it } from "vitest";
import type { Request } from "express";
import { parseCheckoutAttribution } from "./metaAttribution.js";

function mockReq(partial: {
  headers?: Record<string, string | undefined>;
  socket?: { remoteAddress?: string };
}): Request {
  return {
    headers: partial.headers ?? {},
    socket: partial.socket ?? { remoteAddress: "127.0.0.1" },
  } as unknown as Request;
}

describe("parseCheckoutAttribution", () => {
  it("prefers body attribution over cookies", () => {
    const attr = parseCheckoutAttribution(
      {
        fbp: "fb.1.body",
        fbc: "fb.1.click",
        utmSource: "meta",
        utmMedium: "cpc",
        utmCampaign: "spring",
        utmContent: "ad1",
        utmTerm: "vin+report",
        eventSourceUrl: "https://kmcheck.com/en/checkout?vin=X",
      },
      mockReq({
        headers: {
          cookie: "_fbp=fb.1.cookie; _fbc=fb.1.cookieclick",
          "user-agent": "TestAgent/1.0",
          "x-forwarded-for": "203.0.113.9, 10.0.0.1",
        },
      }),
    );
    expect(attr.metaFbp).toBe("fb.1.body");
    expect(attr.metaFbc).toBe("fb.1.click");
    expect(attr.utmSource).toBe("meta");
    expect(attr.utmMedium).toBe("cpc");
    expect(attr.utmCampaign).toBe("spring");
    expect(attr.utmContent).toBe("ad1");
    expect(attr.utmTerm).toBe("vin+report");
    expect(attr.clientIp).toBe("203.0.113.9");
    expect(attr.clientUserAgent).toBe("TestAgent/1.0");
    expect(attr.eventSourceUrl).toContain("/checkout");
  });

  it("falls back to _fbp/_fbc cookies", () => {
    const attr = parseCheckoutAttribution(
      {},
      mockReq({
        headers: {
          cookie: "_fbp=fb.1.fromcookie; _fbc=fb.1.fromcookieclick",
        },
        socket: { remoteAddress: "::1" },
      }),
    );
    expect(attr.metaFbp).toBe("fb.1.fromcookie");
    expect(attr.metaFbc).toBe("fb.1.fromcookieclick");
    expect(attr.clientIp).toBe("::1");
  });
});
