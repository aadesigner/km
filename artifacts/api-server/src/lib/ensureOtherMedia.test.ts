import { describe, expect, it } from "vitest";
import { ensureOtherMedia, transformVinPhotoData } from "./imageProxy.js";

describe("ensureOtherMedia", () => {
  it("keeps existing otherMedia untouched", () => {
    const input = {
      otherMedia: [{ url: "https://cdn.example.com/a.webp", kind: "image", source: "inspection" }],
      photos: ["https://v-h-r.b-cdn.net/vhr/media/x.webp"],
      serviceHistory: [{ title: "Vehicle inspection" }],
    };
    const out = ensureOtherMedia(input);
    expect(out.otherMedia).toEqual(input.otherMedia);
  });

  it("hydrates dossier CDN URLs from photos when inspection history exists", () => {
    const out = ensureOtherMedia({
      photos: [
        "https://copart.example.com/lot.jpg",
        "https://v-h-r.b-cdn.net/vhr/media/insp.webp",
        "https://v-h-r.b-cdn.net/vhr/documents/report.pdf",
      ],
      serviceHistory: [{ title: "Vehicle inspection", mileage: 1000 }],
    });
    expect(out.otherMedia?.map((m) => (m as { url: string }).url)).toEqual([
      "https://v-h-r.b-cdn.net/vhr/media/insp.webp",
      "https://v-h-r.b-cdn.net/vhr/documents/report.pdf",
    ]);
    expect((out.otherMedia?.[1] as { kind?: string }).kind).toBe("document");
  });

  it("does not invent otherMedia without inspection signal", () => {
    const out = ensureOtherMedia({
      photos: ["https://v-h-r.b-cdn.net/vhr/media/listing.webp"],
      accidents: [{ date: "2024-01-01" }],
    });
    expect(out.otherMedia).toBeUndefined();
  });

  it("proxies hydrated otherMedia URLs in transformVinPhotoData", () => {
    const out = transformVinPhotoData(
      {
        photos: ["https://v-h-r.b-cdn.net/vhr/media/insp.webp"],
        serviceHistory: [{ title: "Vehicle inspection" }],
      },
      1,
    ) as Record<string, unknown>;
    const media = out.otherMedia as Array<{ url: string }> | undefined;
    expect(media?.[0]?.url).toContain("/api/vin/image?token=");
  });
});
