import { describe, expect, it } from "vitest";
import { ensureExpandableDetails, splitColonTitle } from "./history-event-details";

describe("splitColonTitle", () => {
  it("splits license plate and diagnosis titles", () => {
    expect(splitColonTitle("License plate: 12가3456")).toEqual({
      title: "License plate",
      label: "License plate",
      value: "12가3456",
    });
    expect(splitColonTitle("Diagnosis: Engine OK")).toEqual({
      title: "Diagnosis",
      label: "Diagnosis",
      value: "Engine OK",
    });
  });

  it("ignores URLs", () => {
    expect(splitColonTitle("Photo: https://cdn.example.com/a.jpg")).toBeNull();
  });
});

describe("ensureExpandableDetails", () => {
  it("keeps provider details when present", () => {
    const out = ensureExpandableDetails({
      title: "Car inspection completed",
      details: [{ label: "Inspection station", value: "Seoul" }],
      date: "2024-06-11",
    });
    expect(out.details.some((d) => /inspection station/i.test(d.label) && d.value === "Seoul")).toBe(true);
  });

  it("synthesizes details from date when none exist", () => {
    const out = ensureExpandableDetails({
      title: "Korean performance inspection",
      date: "2023-05-01",
    });
    expect(out.title).toBe("Korean performance inspection");
    expect(out.details.some((d) => d.label === "Date" && d.value === "2023-05-01")).toBe(true);
  });

  it("splits colon titles into expandable rows", () => {
    const out = ensureExpandableDetails({
      title: "License plate: 서울12가3456",
      date: "2022-01-01",
    });
    expect(out.title).toBe("License plate");
    expect(out.details[0]).toEqual({ label: "License plate", value: "서울12가3456" });
  });

  it("appends mileage onto export cards that only have date of occurrence", () => {
    const out = ensureExpandableDetails({
      title: "Export declaration",
      details: [{ label: "Date of occurrence", value: "April 18, 2024" }],
      mileage: 106_526,
    });
    expect(out.details.some((d) => /occurrence/i.test(d.label))).toBe(true);
    expect(out.details.some((d) => /mileage/i.test(d.label) && /106,?526\s*km/i.test(d.value))).toBe(true);
  });

  it("keeps long Korean recall defect text even when a date detail already exists", () => {
    const defect =
      "As a problem was discovered where the engine cover may interfere with the engine wiring, there is a defect that could potentially affect engine performance in certain conditions.";
    const out = ensureExpandableDetails({
      title: "Recall",
      details: [{ label: "Recall date", value: "2023-04-12" }],
      date: "2023-04-12",
      subtitle: defect,
    });
    expect(out.details.some((d) => /recall date/i.test(d.label))).toBe(true);
    const desc = out.details.find((d) => /description|details/i.test(d.label));
    expect(desc?.value).toBe(defect);
  });

  it("does not invent Description from a date-only subtitle", () => {
    const out = ensureExpandableDetails({
      title: "Recall",
      details: [
        { label: "Recall date", value: "November 29, 2021" },
        { label: "Description", value: "November 29, 2021" },
      ],
      date: "2021-11-29",
      subtitle: "November 29, 2021",
    });
    expect(out.details.some((d) => /description|details/i.test(d.label))).toBe(false);
    expect(out.details.some((d) => /recall date/i.test(d.label))).toBe(true);
  });
});
