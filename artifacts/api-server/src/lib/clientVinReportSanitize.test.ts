import { describe, expect, it } from "vitest";
import {
  sanitizeVinReportDataForClient,
  toClientReportLayout,
} from "./clientVinReportSanitize.js";

describe("toClientReportLayout", () => {
  it("maps internal stamps to opaque layouts", () => {
    expect(toClientReportLayout("getcarapi")).toBe("events");
    expect(toClientReportLayout("carstat_usa")).toBe("usa_document");
    expect(toClientReportLayout("carstat_vhr")).toBe("html_bundle");
    expect(toClientReportLayout("other")).toBeNull();
  });
});

describe("sanitizeVinReportDataForClient", () => {
  it("strips vendor stamps and carfax/autocheck type", () => {
    const out = sanitizeVinReportDataForClient({
      dataSource: "carstat_usa",
      make: "Toyota",
      pdfReport: {
        type: "carfax",
        hasHtml: true,
        htmlUrl: "https://report-cars.b-cdn.net/foo.html",
        pdfUrl: "https://report-cars.b-cdn.net/foo.pdf",
      },
      mileageHistory: [{ date: "2020-01-01", source: "Carfax" }],
    });

    expect(out).toBeTruthy();
    expect(out!.dataSource).toBeUndefined();
    expect(out!.providerName).toBeUndefined();
    expect(out!.reportLayout).toBe("usa_document");
    expect(out!.pdfReport).toMatchObject({
      type: "document",
      hasHtml: true,
      hasPdf: true,
      htmlUrl: null,
      pdfUrl: null,
    });
    expect(JSON.stringify(out)).not.toMatch(/carfax|carstat|getcarapi|autocheck/i);
  });

  it("maps getcarapi to events layout", () => {
    const out = sanitizeVinReportDataForClient({
      dataSource: "getcarapi",
      make: "Honda",
    });
    expect(out!.reportLayout).toBe("events");
    expect(out!.dataSource).toBeUndefined();
  });

  it("maps carstat_vhr and redacts report urls", () => {
    const out = sanitizeVinReportDataForClient({
      dataSource: "carstat_vhr",
      vhrReports: [
        {
          sourceId: 1,
          sourceName: "Some Carstat Product",
          htmlUrl: "https://v-h-r.b-cdn.net/x.html",
          hasHtml: true,
        },
      ],
    });
    expect(out!.reportLayout).toBe("html_bundle");
    expect(out!.dataSource).toBeUndefined();
    const reports = out!.vhrReports as Array<Record<string, unknown>>;
    expect(reports[0].htmlUrl).toBeNull();
    expect(String(reports[0].sourceName)).not.toMatch(/carstat/i);
  });

  it("leaves classic reports (no dataSource) as structured with no layout stamp", () => {
    const out = sanitizeVinReportDataForClient({
      make: "Toyota",
      mileageHistory: [{ source: "Dealer" }],
    });
    expect(out!.reportLayout).toBeUndefined();
    expect(out!.dataSource).toBeUndefined();
    expect((out!.mileageHistory as Array<{ source: string }>)[0].source).toBe("Dealer");
  });

  it("is idempotent when re-run on an already-sanitized payload", () => {
    const once = sanitizeVinReportDataForClient({
      dataSource: "getcarapi",
      make: "Honda",
    })!;
    const twice = sanitizeVinReportDataForClient(once)!;
    expect(twice.reportLayout).toBe("events");
    expect(twice.dataSource).toBeUndefined();
  });
});
