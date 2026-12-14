import { describe, expect, it } from "vitest";
import {
  extractExplicitRegistryMileageKm,
  hasStructuredVhrReport,
  historyEventMileageKm,
  normalizeCarstatVhrJsonPayloads,
  parseVehicleTitle,
  simplifyInspectionAccidentDescription,
} from "./carstatVhrNormalize.js";

describe("carstatVhrNormalize", () => {
  it("parses vehicle titles", () => {
    expect(parseVehicleTitle("2018 Honda CR-V EX AWD")).toEqual({
      year: 2018,
      make: "Honda",
      model: "CR-V",
      trim: "EX AWD",
    });
  });

  it("maps schema v2 vehicles + listings into structured report fields", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        vin: "7FARW2H56JE022576",
        language: "en",
        source: {
          id: 2,
          sections: [
            {
              type: "vehicles",
              items: [
                {
                  year: 2018,
                  title: "2018 Honda CR-V EX AWD",
                  body_type: 5,
                  fuel: 4,
                  transmission: 1,
                  hp: 190,
                  engine_size: 1498,
                },
              ],
            },
            {
              type: "listings",
              items: [
                {
                  auction_at: "2026-08-12T10:00:00Z",
                  odometer: 93420,
                  price: 19950,
                  main_damage_id: 1,
                  second_damage_id: 2,
                  condition_label: "run and drives",
                  marketplace: "copart.com",
                  country_iso: "US",
                  location_details: { country: "US", city: "Houston", region: "TX" },
                  images: ["https://v-h-r.b-cdn.net/vhr/media/demo.webp"],
                  source_data: { currency: "USD", odometer_unit: "km" },
                },
              ],
            },
            {
              type: "equipment",
              items: [
                {
                  options: [
                    {
                      id: 101,
                      name_translations: { en: "Adaptive cruise control" },
                      description_translations: { en: "Demo" },
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    ], { vin: "7FARW2H56JE022576" });

    expect(out.dataSource).toBe("carstat_vhr");
    expect(out.make).toBe("Honda");
    expect(out.model).toBe("CR-V");
    expect(out.year).toBe(2018);
    expect(out.bodyType).toBe("SUV");
    expect(out.fuelType).toBe("Gasoline");
    expect(out.transmission).toBe("Automatic");
    expect(out.odometer).toBe(93420);
    expect(out.mileageHistory?.length).toBe(1);
    expect(out.auctionHistory?.length).toBe(1);
    expect(out.auctionHistory?.[0]?.primaryDamage).toBe("Front End");
    expect(out.auctionHistory?.[0]?.secondaryDamage).toBe("Rear End");
    // Listing damage ids alone must not invent accident rows.
    expect(out.accidents?.length ?? 0).toBe(0);
    expect(out.photos?.[0]).toContain("v-h-r.b-cdn.net");
    expect(out.vehicleExtras?.some((x) => x.label === "Adaptive cruise control")).toBe(true);
    expect(out.marketData?.lastAuctionPrice).toBe(19950);
    expect(hasStructuredVhrReport({ ...out, dataSource: "carstat_vhr" })).toBe(true);
  });

  it("does not mix Archive Alpha EU stubs / Euro 6 / marketplace-as-service onto US Copart cars", () => {
    const out = normalizeCarstatVhrJsonPayloads(
      [
        {
          schema_version: 2,
          vin: "7FARW2H56JE022576",
          source: {
            id: 1,
            sections: [
              {
                type: "vehicles",
                items: [{ year: 2018, title: "2018 Honda CR-V EX AWD" }],
              },
              {
                type: "listings",
                items: [
                  {
                    sale_date: "2026-04-15",
                    final_price: 11550,
                    currency: "USD",
                    marketplace: "copart.com",
                    country_iso: "US",
                    odometer_km: 89420,
                    status_label: "sold",
                  },
                ],
              },
            ],
          },
        },
        {
          schema_version: 2,
          vin: "7FARW2H56JE022576",
          source: {
            id: 2,
            sections: [
              {
                type: "listings",
                items: [
                  {
                    auction_at: "2026-08-12T10:00:00Z",
                    price: 19950,
                    marketplace: "European marketplace",
                    country_iso: "DE",
                    location_details: { country: "DE", city: "Houston", region: "TX, Demo region" },
                    source_data: {
                      currency: "USD",
                      emissions: { standard: "Euro 6", co2_g_km: 151 },
                      service_history: {
                        records_count: 3,
                        last_service_at: "2026-06-20",
                        last_service_odometer_km: 91920,
                      },
                    },
                  },
                  {
                    auction_at: "2026-07-02T09:00:00Z",
                    price: 20950,
                    marketplace: "Korean marketplace",
                    country_iso: "KR",
                    source_data: {
                      currency: "USD",
                      emissions: { standard: "Euro 6", co2_g_km: 151 },
                      service_history: {
                        records_count: 3,
                        last_service_at: "2026-06-20",
                        last_service_odometer_km: 91920,
                      },
                    },
                  },
                ],
              },
            ],
          },
        },
      ],
      { vin: "7FARW2H56JE022576" },
    );

    expect(out.make).toBe("Honda");
    expect(out.country).toMatch(/United States|US/i);
    expect(out.auctionHistory?.length).toBe(1);
    expect(out.auctionHistory?.[0]?.finalPrice).toBe(11550);
    expect(out.serviceHistory?.length ?? 0).toBe(0);
    expect(out.vehicleExtras?.some((x) => /euro\s*6/i.test(x.value ?? ""))).toBe(false);
    expect(out.vehicleExtras?.some((x) => /co₂|co2/i.test(x.label ?? ""))).toBe(false);
    expect(out.insuranceClaims?.length ?? 0).toBe(0);
  });

  it("collapses same-day near-duplicate mileage from Copart + marketplace stubs into one row", () => {
    const out = normalizeCarstatVhrJsonPayloads(
      [
        {
          schema_version: 2,
          vin: "7FARW2H56JE022576",
          source: {
            id: 1,
            sections: [
              {
                type: "listings",
                items: [
                  {
                    sale_date: "2026-08-12T10:00:00Z",
                    odometer_km: 93540,
                    final_price: 11200,
                    currency: "USD",
                    marketplace: "copart.com",
                    main_damage: "Front bumper repaired",
                    second_damage: "Minor body scratches",
                    status_label: "sold",
                    country_iso: "US",
                  },
                  {
                    sale_date: "2026-08-12T10:00:00Z",
                    odometer_km: 93580,
                    final_price: 11200,
                    currency: "USD",
                    marketplace: "US auction",
                    main_damage_id: 8,
                    status_label: "sold",
                    country_iso: "US",
                  },
                  {
                    sale_date: "2026-08-12T10:00:00Z",
                    odometer_km: 93500,
                    final_price: 18500,
                    currency: "USD",
                    marketplace: "Korean marketplace",
                    main_damage_id: 8,
                    status_label: "sold",
                    country_iso: "KR",
                  },
                ],
              },
            ],
          },
        },
      ],
      { vin: "7FARW2H56JE022576" },
    );

    const day = (out.mileageHistory ?? []).filter((m) => String(m.date ?? "").startsWith("2026-08-12"));
    expect(day).toHaveLength(1);
    expect(day[0]?.source).toMatch(/Copart/i);
    expect(day[0]?.odometer).toBe(93540);
    expect(day[0]?.primaryDamage).toMatch(/Front bumper repaired/i);
  });

  it("keeps pre-accident amounts intact and drops DE Houston mashup auctions on US VINs", () => {
    const out = normalizeCarstatVhrJsonPayloads(
      [
        {
          schema_version: 2,
          vin: "7FARW2H56JE022576",
          source: {
            id: 1,
            sections: [
              {
                type: "listings",
                items: [
                  {
                    sale_date: "2026-04-15",
                    final_price: 11550,
                    pre_accident_price: 20200,
                    currency: "USD",
                    marketplace: "copart.com",
                    country_iso: "US",
                    location_details: { country: "US", city: "Dallas", region: "TX" },
                    status_label: "sold",
                  },
                  {
                    sale_date: "2026-06-15",
                    final_price: 12950,
                    pre_accident_price: 21600,
                    currency: "USD",
                    marketplace: "iaai.com",
                    country_iso: "US",
                    status_label: "sold",
                  },
                  {
                    sale_date: "2026-08-15",
                    final_price: 24000350,
                    pre_accident_price: 24009000,
                    currency: "KRW",
                    marketplace: "encar.com",
                    country_id: 122,
                    status_label: "sold",
                  },
                ],
              },
            ],
          },
        },
        {
          schema_version: 2,
          source: {
            id: 3,
            sections: [
              {
                type: "listings",
                items: [
                  {
                    sale_date: "2026-08-12",
                    final_price: 19950,
                    currency: "USD",
                    auction_name: "European vehicle auction",
                    seller_country: "DE",
                    seller_location: "Houston",
                    location_details: { country: "DE", city: "Houston", region: "TX" },
                    emission_standard: "Euro 6",
                    status_label: "sold",
                  },
                ],
              },
            ],
          },
        },
      ],
      { vin: "7FARW2H56JE022576" },
    );

    expect(out.auctionHistory?.some((a) => /DE|Germany/i.test(String(a.country ?? "")))).toBe(false);
    expect(out.auctionHistory?.every((a) => !/houston/i.test(String(a.city ?? "")))).toBe(true);
    const pre = out.vehicleExtras?.filter((x) => x.label === "Pre-accident value") ?? [];
    expect(pre.every((x) => !/KRW/i.test(x.value ?? ""))).toBe(true);
    expect(pre.some((x) => /20,200 USD/.test(x.value ?? ""))).toBe(true);
    expect(pre.every((x) => !/^20 · 200/.test(x.value ?? ""))).toBe(true);
  });

  it("replaces illustrative Carstat demo Jeep photos with Honda CR-V stock", () => {
    const jeep =
      "https://v-h-r.b-cdn.net/vhr/media/017760110fc426b7d79008da1c0427467829a05cd60dcfdb3ca4a5a9a0b39f42.webp";
    const out = normalizeCarstatVhrJsonPayloads(
      [
        {
          schema_version: 2,
          vin: "7FARW2H56JE022576",
          example_note: "FREE DEMONSTRATION. Photographs are illustrative.",
          source: {
            id: 1,
            sections: [
              {
                type: "vehicles",
                items: [{ year: 2018, title: "2018 Honda CR-V EX AWD" }],
              },
              {
                type: "listings",
                items: [
                  {
                    sale_date: "2026-04-15T14:00:00Z",
                    final_price: 11550,
                    currency: "USD",
                    marketplace: "copart.com",
                    images: [jeep],
                  },
                ],
              },
            ],
          },
        },
      ],
      { vin: "7FARW2H56JE022576" },
    );

    expect(out.make).toBe("Honda");
    expect(out.photos).toEqual(["/demo-cars/honda-crv.jpg"]);
    expect(out.photosHd).toEqual(["/demo-cars/honda-crv.jpg"]);
  });

  it("keeps Copart mileage + vehicle specs when sale_date is null (uses report date)", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        generated_at: "2026-10-24T00:20:00Z",
        source: {
          id: 1,
          sections: [
            {
              type: "vehicles",
              items: [{
                title: "2026 Toyota Corola",
                year: 2026,
                fuel_label: "gasoline",
                color_label: "black",
                body_type_label: "sedan",
                transmission_label: "automatic",
                cylinders: 4,
                vehicle_type_label: "automobile",
              }],
            },
            {
              type: "listings",
              items: [{
                sale_date: null,
                odometer_km: 32955,
                odometer_mi: 20477,
                lot: "72438206",
                marketplace: "copart.com",
                currency: "USD",
                condition_label: "run and drives",
                main_damage_id: 3,
                keys_available: true,
                archived: false,
                images: ["https://example.com/a.jpg"],
              }],
            },
          ],
        },
      },
    ], { vin: "5YFB4MDE0TP377402" });

    expect(out.odometer).toBe(32955);
    expect(out.mileageHistory?.some((m) => m.odometer === 32955 && m.source === "Copart")).toBe(true);
    expect(out.mileageHistory?.find((m) => m.odometer === 32955)?.date).toBe("2026-10-24");
    expect(out.isSalvage).toBe(true);
    expect(out.mileageHistory?.some((m) => /#?\d{5,}/.test(m.lotStatus ?? ""))).toBe(false);
    expect(out.auctionHistory?.some((a) => /#?\d{5,}/.test(a.lotStatus ?? ""))).toBe(false);
    expect(out.vehicleExtras?.some((x) => /listing id/i.test(x.label ?? ""))).toBe(false);
    expect(out.fuelType).toMatch(/Gasoline/i);
    expect(out.color).toMatch(/black/i);
    expect(out.cylinders).toBe(4);
    expect(out.vehicleExtras?.some((x) => x.label === "Odometer (miles)" && x.value?.includes("20,477"))).toBe(true);
    expect(out.vehicleExtras?.some((x) => x.label === "Keys")).toBe(true);
    expect(out.photos?.length).toBe(1);
  });

  it("maps ACV / repair / price_history averages into marketData + extras", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        source: {
          id: 1,
          sections: [
            {
              type: "listings",
              items: [
                {
                  sale_date: "2026-04-15T14:00:00Z",
                  odometer_km: 89420,
                  final_price: 11550,
                  bid: 10700,
                  buy_now_price: 13200,
                  pre_accident_price: 20200,
                  estimate_repair_price: 1750,
                  actual_cash_value: 19700,
                  keys_available: true,
                  airbags_label: "intact",
                  marketplace: "copart.com",
                  currency: "USD",
                  price_history: [
                    { date: "2026-04-10", price: 9700, bid: 9000 },
                    { date: "2026-04-15", price: 11200, final_bid: 11200 },
                  ],
                },
              ],
            },
          ],
        },
      },
    ], { vin: "7FARW2H56JE022576" });

    expect(out.marketData?.estimatedValue).toBe(19700);
    expect(out.marketData?.lastAuctionPrice).toBe(11550);
    expect(out.vehicleExtras?.some((x) => x.label === "Actual cash value (ACV)")).toBe(true);
    expect(out.vehicleExtras?.some((x) => x.label === "Estimated repair cost")).toBe(true);
    expect(out.vehicleExtras?.some((x) => x.label === "Average price" && x.value?.includes("USD"))).toBe(true);
    // price_history feeds averages/extras only — not auction timeline rows.
    expect(out.auctionHistory?.some((a) => a.lotStatus === "Price history")).toBe(false);
    expect(out.auctionHistory?.length).toBe(1);
  });

  it("does not label Korean-won-scale amounts as EUR/USD", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        source: {
          id: 3,
          sections: [
            {
              type: "listings",
              items: [
                {
                  sale_date: "2026-08-15",
                  price: 41_500_000,
                  currency: "eur",
                  marketplace: "European vehicle auction",
                  seller_country: "DE",
                  price_history: [
                    { date: "2026-07-01", price_with_tax: "41,500,000 EUR" },
                    { date: "2026-08-01", price_with_tax: "40,900,000 EUR" },
                  ],
                },
              ],
            },
          ],
        },
      },
      // European VIN so the EU listing is kept (NA VINs drop EU mashups).
    ], { vin: "WVWZZZ3CZCE064077" });

    expect(out.marketData?.currency).toBe("KRW");
    expect(out.marketData?.lastAuctionPrice).toBe(41_500_000);
    expect(out.vehicleExtras?.some((x) => x.label === "Average price" && x.value?.includes("EUR"))).toBe(false);
    expect(out.vehicleExtras?.some((x) => x.label === "Average price" && /KRW/.test(x.value ?? ""))).toBe(true);
  });

  it("maps archive-beta listing identity + EUR pricing on European VINs", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        source: {
          id: 3,
          sections: [
            {
              type: "listings",
              items: [
                {
                  make: "Volkswagen",
                  model: "Passat",
                  first_reg_year: 2012,
                  trim_line: "Comfortline",
                  body_color: "Grey",
                  fuel_type: "Petrol",
                  gear_box: "Automatic",
                  engine_descr: "1.8L gasoline",
                  hp: 160,
                  mileage: 93420,
                  mileage_name: "km",
                  main_damage: "Front bumper repaired",
                  second_damage: "Minor body scratches",
                  price: 19950,
                  price_with_tax: 19950,
                  price_without_tax: 16764.71,
                  currency: "eur",
                  seller_country: "DE",
                  seller_location: "Berlin",
                  auction_name: "European vehicle auction",
                  sale_date: "2026-08-12",
                  days_to_sell: 41,
                  seats: 5,
                  price_history: [
                    { date: "2026-07-02", price_with_tax: "20,950.00 EUR" },
                    { date: "2026-08-01", price_with_tax: "19,950.00 EUR" },
                  ],
                },
              ],
            },
          ],
        },
      },
    ], { vin: "WVWZZZ3CZCE064077" });

    expect(out.make).toMatch(/Volkswagen|VW/i);
    expect(out.model).toMatch(/Passat/i);
    expect(out.year).toBe(2012);
    expect(out.color).toBe("Grey");
    expect(out.auctionHistory?.[0]?.primaryDamage).toBe("Front bumper repaired");
    expect(out.auctionHistory?.[0]?.currency).toBe("EUR");
    expect(out.marketData?.estimatedValue).toBe(20450);
    expect(out.vehicleExtras?.some((x) => x.label === "Price without tax")).toBe(true);
    expect(out.country).toMatch(/Germany|DE|Europe/i);
  });

  it("keeps Copart damage ids and drops Encar mashups on US-origin VINs", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        source: {
          id: 1,
          sections: [
            {
              type: "listings",
              items: [
                {
                  sale_date: "2026-04-15T14:00:00Z",
                  odometer_km: 89420,
                  final_price: 11550,
                  bid: 10700,
                  buy_now_price: 13200,
                  main_damage_id: 1,
                  second_damage_id: 2,
                  condition_label: "run and drives",
                  status_label: "sold",
                  marketplace: "copart.com",
                  listing_type: "auction",
                  lot: "DEMO-1",
                  currency: "USD",
                  country_id: 1,
                },
                {
                  sale_date: "2026-08-15T14:00:00Z",
                  odometer_km: 92420,
                  final_price: 24000350,
                  marketplace: "encar.com",
                  listing_type: "marketplace",
                  currency: "KRW",
                  condition_label: "run and drives",
                  status_label: "sold",
                  main_damage_id: 1,
                  second_damage_id: 2,
                  country_id: 122,
                  korean_history: {
                    inspect: {
                      overall_result: "minor_repairs",
                      body_panels: [
                        { part: "front_bumper", action: "repainted" },
                      ],
                    },
                    insurance: {
                      accidents: [
                        { date: "2026-02-03", currency: "KRW", own_damage: 1280000, third_party_damage: 0 },
                      ],
                    },
                  },
                },
              ],
            },
          ],
        },
      },
    ], { vin: "7FARW2H56JE022576" });

    expect(out.auctionHistory?.length).toBe(1);
    expect(out.auctionHistory?.[0]?.primaryDamage).toBe("Front End");
    expect(out.auctionHistory?.[0]?.lotStatus).toBe("Sold");
    expect(out.auctionHistory?.[0]?.country).toBe("US");
    expect(out.mileageHistory?.some((m) => /Copart/i.test(m.source ?? ""))).toBe(true);
    expect(out.mileageHistory?.some((m) => /Encar|Korean/i.test(m.source ?? ""))).toBe(false);
    expect(out.insuranceClaims?.length ?? 0).toBe(0);
    expect(out.accidents?.some((a) => a.type === "insurance")).toBe(false);
    expect(out.vehicleExtras?.some((x) => x.label === "Front Bumper")).toBe(false);
    expect(out.country).toMatch(/United States|US/i);
  });

  it("extracts Archive Alpha US auction price/odo/damage without EU/KR stubs", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        vin: "7FARW2H56JE022576",
        source: {
          id: 2,
          sections: [
            {
              type: "vehicles",
              items: [{ year: 2018, title: "2018 Honda CR-V EX AWD", fuel_label: "gasoline", body_type_label: "suv" }],
            },
            {
              type: "listings",
              items: [
                {
                  auction_at: "2026-08-12T10:00:00Z",
                  price: 19950,
                  marketplace: "European marketplace",
                  country_iso: "DE",
                  odometer: 93420,
                  location_details: { country: "DE", city: "Berlin", region: "Demo region" },
                  source_data: { currency: "USD", emissions: { standard: "Euro 6" } },
                },
                {
                  auction_at: "2026-08-12T10:00:00Z",
                  price: 11200,
                  marketplace: "US auction",
                  country_iso: "US",
                  odometer: 93580,
                  damage: 17,
                  second_damage: 22,
                  location_details: { country: "US", city: "Houston", region: "Demo region" },
                  source_data: {
                    currency: "USD",
                    emissions: { standard: "Euro 6", co2_g_km: 151 },
                    service_history: { records_count: 3, last_service_at: "2026-06-20" },
                  },
                },
              ],
            },
          ],
        },
      },
    ], { vin: "7FARW2H56JE022576" });

    expect(out.auctionHistory?.length).toBe(1);
    expect(out.auctionHistory?.[0]?.finalPrice).toBe(11200);
    expect(out.auctionHistory?.[0]?.currency).toBe("USD");
    expect(out.auctionHistory?.[0]?.city).toMatch(/Houston/i);
    expect(out.mileageHistory?.length).toBe(1);
    expect(out.mileageHistory?.[0]?.odometer).toBe(93580);
    expect(out.mileageHistory?.[0]?.source).toMatch(/US Auction/i);
    expect(out.serviceHistory?.length ?? 0).toBe(0);
    expect(out.vehicleExtras?.some((x) => /euro\s*6/i.test(x.value ?? ""))).toBe(false);
  });

  it("maps export_declaration dotted dates and comma mileage into history + registry", () => {
    const out = normalizeCarstatVhrJsonPayloads(
      [
        {
          schema_version: 2,
          source: {
            id: 68,
            sections: [
              {
                type: "korean_insurance",
                items: [
                  {
                    korea_section: "export_declaration",
                    data: {
                      status: "done",
                      data: {
                        export_date: "2024.06.15",
                        mileage: "214,408",
                        model_name: "K3",
                        is_total_loss: false,
                      },
                    },
                  },
                  {
                    korea_section: "mileage",
                    data: {
                      list: [
                        { date: "2024-04-15", km: "200 000", source: "Car insurance company" },
                      ],
                    },
                  },
                ],
              },
            ],
          },
        },
      ],
      { vin: "KNAF241BEMA915413" },
    );

    expect(out.mileageHistory?.some(
      (m) => m.odometer === 214_408 && m.source === "Export declaration" && m.date === "2024-06-15",
    )).toBe(true);
    expect(out.registryHistory?.some(
      (e) => e.type === "export" && e.date === "2024-06-15" && e.mileage === 214_408,
    )).toBe(true);
    expect(out.vehicleExtras?.some((x) => x.label === "Export mileage")).toBe(true);
  });

  it("maps korean_insurance sections into claims / owners / identity", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        source: {
          id: 68,
          sections: [
            {
              type: "korean_insurance",
              items: [{ korea_section: "car_info", data: { brand: "Kia", model: "K3", year: "2021", fuel: "Gasoline" } }],
            },
            {
              type: "korean_insurance",
              items: [{
                korea_section: "ownership",
                data: {
                  owner_count: 1,
                  owner_changes: [{ date: "2021-03-17", type: "Initial registration" }],
                },
              }],
            },
            {
              type: "korean_insurance",
              items: [{
                korea_section: "accidents_detail",
                data: {
                  items: [
                    {
                      date: "2025-04-26",
                      parts_description: ["Rear bumper assembly (replacement)"],
                      center: [{ paid: 6217990, parts: 1986250, labor: 1181540, paint: 1220930, type: "1" }],
                    },
                    {
                      date: "2024-11-08",
                      left: [{ paid: 67680, parts: 10000, labor: 20000, paint: 5000, type: "1" }],
                      center: [{ paid: 99200, parts: 30000, labor: 40000, paint: 10000, type: "3" }],
                      right: [{ paid: 100000, parts: 50000, labor: 25000, paint: 15000, type: "3" }],
                    },
                  ],
                  has_uninsured_period: true,
                  uninsured_period_text: "2023-01-01 ~ 2023-02-15",
                },
              }],
            },
            {
              type: "korean_insurance",
              items: [{
                korea_section: "special_conditions",
                data: { flood: { count: 0 }, theft: { count: 0 }, total_loss: { count: 0 } },
              }],
            },
            {
              type: "korean_insurance",
              items: [{
                korea_section: "mileage",
                data: {
                  has_data: true,
                  list: [
                    { date: "2025-04-18", km: "93 000", source: "Car insurance company" },
                    { date: "2024-04-15", km: "75 383", source: "Car insurance company" },
                  ],
                  last: { date: "2025-04-18", km: "93 000", source: "Car insurance company" },
                },
              }],
            },
            {
              type: "korean_insurance",
              items: [{ korea_section: "price", data: "744~ 1 031" }],
            },
            {
              type: "korean_insurance",
              items: [{ korea_section: "recall_campaigns", data: { status: "done", data: null } }],
            },
            {
              type: "korean_insurance",
              items: [{
                korea_section: "export_declaration",
                data: {
                  status: "done",
                  data: {
                    export_date: "2026-02-01",
                    model_name: "K3",
                    first_registration_date: "2021-03-17",
                    fuel_name: "Gasoline",
                    engine_displacement: 1598,
                    color_name: "White",
                    seats_count: 5,
                    mileage: 106526,
                    is_total_loss: false,
                    length: 4655,
                    width: 1800,
                    height: 1440,
                  },
                },
              }],
            },
            {
              type: "korean_insurance",
              items: [{
                korea_section: "summary",
                data: {
                  total_loss: 0,
                  theft: 0,
                  flood: 0,
                  my_damage_count: 4,
                  my_damage_sum: 8891909,
                  other_damage_count: 1,
                  other_damage_sum: 1629590,
                  owner_count: 1,
                  registration_number: "287러8406",
                  report_date: "2026-01-19",
                },
              }],
            },
          ],
        },
      },
    ], { vin: "KNAF241BEMA915413" });

    expect(out.make).toBe("Kia");
    expect(out.model).toBe("K3");
    expect(out.year).toBe(2021);
    expect(out.ownerHistory?.length).toBe(1);
    expect(out.insuranceClaims?.[0]?.lossAmount).toBe(6217990);
    expect(out.insuranceClaims?.[0]?.type).toBe("insurance_own_damage");
    const novClaimAccidents = (out.accidents ?? []).filter((a) => a.date === "2024-11-08");
    expect(novClaimAccidents.reduce((sum, a) => sum + (a.lossAmount ?? 0), 0)).toBe(266880);
    expect(novClaimAccidents.length).toBe(3);
    const novTyped = out.insuranceClaims?.filter((c) => c.date === "2024-11-08") ?? [];
    expect(novTyped.length).toBe(3);
    expect(novTyped.some((c) => c.type === "insurance_own_damage" && c.lossAmount === 67680)).toBe(true);
    expect(novTyped.some((c) => c.type === "insurance_third_party" && c.lossAmount === 100000)).toBe(true);
    expect(out.accidents?.some((a) => a.type === "insurance")).toBe(true);
    expect(out.isFlooded).toBe(false);
    expect(out.country).toMatch(/Korea|KR/i);
    expect(out.odometer).toBe(106526);
    expect(out.mileageHistory?.some((m) => m.odometer === 93000)).toBe(true);
    expect(out.mileageHistory?.some((m) => m.odometer === 106526 && m.source === "Export declaration")).toBe(true);
    expect(out.marketData?.estimatedValue).toBe(8_875_000);
    expect(out.marketData?.currency).toBe("KRW");
    expect(out.vehicleExtras?.some((x) => x.label === "Korean market price")).toBe(true);
    expect(out.vehicleExtras?.some((x) => x.label === "Recall campaigns" && x.value === "None recorded")).toBe(true);
    expect(out.vehicleExtras?.some((x) => x.label === "Export date")).toBe(true);
    expect(out.vehicleExtras?.some((x) => x.label === "Own damage claims")).toBe(true);
    expect(out.vehicleExtras?.some((x) => x.label === "Uninsured period")).toBe(true);
    expect(out.isFlooded).toBe(false);
    expect(out.isSalvage).toBe(false);
    expect(out.registryHistory?.some((e) => e.type === "insurance" || e.type === "ownership")).toBe(true);
    expect(out.registryHistory?.some((e) => e.type === "first_registration" && e.date === "2021-03-17")).toBe(true);
    expect(out.registryHistory?.some((e) => e.type === "export" && e.date === "2026-02-01")).toBe(true);
    expect(out.registryHistory?.some((e) => e.type === "no_insurance")).toBe(true);
    expect(out.vehicleExtras?.some((x) => x.label === "Export total loss" && x.value === "No")).toBe(true);
  });

  it("flags salvage when export declaration marks total loss", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        vin: "KNAF241BEMA915413",
        source: {
          id: 68,
          sections: [{
            type: "korean_insurance",
            items: [{
              korea_section: "export_declaration",
              data: {
                status: "done",
                data: {
                  export_date: "2026-02-01",
                  model_name: "K3",
                  is_total_loss: true,
                  total_loss_description: "Economic total loss",
                  mileage: 106526,
                },
              },
            }],
          }],
        },
      },
    ], { vin: "KNAF241BEMA915413" });

    expect(out.isSalvage).toBe(true);
    expect(out.vehicleExtras?.some((x) => x.label === "Export total loss" && /Economic total loss|Yes/i.test(x.value ?? ""))).toBe(true);
    expect(out.accidents?.some((a) => a.type === "total_loss")).toBe(true);
    expect(out.registryHistory?.some((e) => e.type === "total_loss")).toBe(true);
  });

  it("does not let korean_insurance car_info overwrite US WMI identity/country", () => {
    const out = normalizeCarstatVhrJsonPayloads(
      [
        {
          schema_version: 2,
          source: {
            id: 1,
            sections: [
              {
                type: "vehicles",
                items: [{ year: 2018, title: "2018 Honda CR-V EX AWD" }],
              },
            ],
          },
        },
        {
          schema_version: 2,
          source: {
            id: 68,
            sections: [
              {
                type: "korean_insurance",
                items: [{ korea_section: "car_info", data: { brand: "Kia", model: "K3", year: "2021", fuel: "Gasoline" } }],
              },
            ],
          },
        },
      ],
      { vin: "7FARW2H56JE022576" },
    );

    expect(out.make).toBe("Honda");
    expect(out.model).toBe("CR-V");
    expect(out.country).toMatch(/United States|US/i);
  });

  it("maps history section vehicle_snapshot + events", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        source: {
          id: 5,
          sections: [
            {
              type: "history",
              items: [{
                checked_at: "2026-08-30T00:00:00+00:00",
                vehicle_snapshot: {
                  brand: "HYUNDAI",
                  model: "CASPER",
                  year: 2022,
                  mileage_km: 75647,
                  fuel_type: "Gasoline",
                  title: "HYUNDAI CASPER Gasoline 1.0",
                },
                summary: { owner_change_count: 3 },
                checks: [{ id: "flood_history", source_label: "Water/Flood Damage", result_key: "not_present" }],
                events: [{
                  occurred_at: "2026-03-11T00:00:00+00:00",
                  type_key: "owner_change",
                  source_label: "Transfer of Ownership",
                }],
              }],
            },
          ],
        },
      },
    ], { vin: "KMHB3518BNW003977" });

    expect(out.make).toMatch(/Hyundai/i);
    expect(out.year).toBe(2022);
    expect(out.odometer).toBe(75647);
    expect(out.ownerHistory?.length).toBe(1);
    expect(out.isFlooded).toBe(false);
    expect(out.vehicleExtras?.some((x) => x.label === "Water/Flood Damage")).toBe(false);
    expect(out.registryHistory?.some((e) => /flood/i.test(e.title ?? ""))).toBe(false);
  });

  it("maps inspection JSON (vehicle_snapshot + findings) into structured fields", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        source: {
          id: 4,
          sections: [
            {
              type: "inspections",
              items: [
                {
                  inspected_at: "2026-09-18T10:30:00Z",
                  vehicle_snapshot: {
                    title: "2018 Honda CR-V EX AWD",
                    make: "Honda",
                    model: "CR-V",
                    year: 2018,
                    body_type: "suv",
                    fuel: "gasoline",
                    odometer: { value: 93420, unit: "km" },
                  },
                  media: [{ image: "https://v-h-r.b-cdn.net/vhr/media/demo.webp", type_key: "photo" }],
                  files: [{
                    id: "document-1",
                    type_key: "inspection_report",
                    original_name: "demonstration-report.pdf",
                    extension: "pdf",
                    url: "https://v-h-r.b-cdn.net/vhr/documents/demo-report.pdf",
                  }],
                  source_claims: [{
                    type_key: "accident",
                    source_label: "Recorded body repair",
                    description: "Bumper repair",
                    result_key: "issue",
                  }],
                  checked_items: [{
                    id: "check-1",
                    result_key: "issue",
                    part_label: "Front Bumper",
                    description: "Cosmetic repair",
                    issue_type_keys: ["repaired", "accident_trace"],
                    accident_relevance_key: "cosmetic",
                  }],
                  conclusions: {
                    evaluation_score: "82/100",
                    notes: "Minor repairs",
                    overall_result_key: "issue",
                    accident_status_key: "ok",
                  },
                },
              ],
            },
          ],
        },
      },
    ]);

    expect(out.make).toBe("Honda");
    expect(out.year).toBe(2018);
    expect(out.odometer).toBe(93420);
    expect(out.mileageHistory?.length).toBe(1);
    // Inspection panel / repair claims stay in extras — not accident history.
    expect(out.accidents?.some((a) => /Front Bumper|Cosmetic|body repair/i.test(`${a.description ?? ""} ${a.primaryDamage ?? ""}`))).toBe(false);
    expect(out.serviceHistory?.some((s) => s.title === "Vehicle inspection")).toBe(true);
    expect(out.serviceHistory?.find((s) => s.title === "Vehicle inspection")?.mileage).toBe(93420);
    expect(out.photos).toContain("https://v-h-r.b-cdn.net/vhr/media/demo.webp");
    expect(out.photosHd).toContain("https://v-h-r.b-cdn.net/vhr/media/demo.webp");
    expect(out.otherMedia?.some((m) => m.url.includes("/vhr/documents/demo-report.pdf"))).toBe(true);
    expect(out.otherMedia?.find((m) => m.url.includes(".pdf"))?.label).toBe("demonstration-report.pdf");
    expect(out.otherMedia?.every((m) => m.source === "inspection")).toBe(true);
    expect(out.otherMedia?.some((m) => m.url.includes("/vhr/media/demo.webp"))).toBe(false);
    // Body-panel issues land in kr_parts_* extras (label + value), not a flat "Front Bumper" row.
    expect(out.vehicleExtras?.some((x) => /Front Bumper/i.test(`${x.label ?? ""} ${x.value ?? ""}`))).toBe(true);
    expect(hasStructuredVhrReport({ ...out, dataSource: "carstat_vhr" })).toBe(true);
  });

  it("maps Carstat inspection media.external_url into main photos (docs stay in otherMedia)", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        source: {
          id: 4,
          sections: [
            {
              type: "inspections",
              items: [
                {
                  inspected_at: "2025-11-02T08:00:00Z",
                  vehicle_snapshot: {
                    make: "Kia",
                    model: "K5",
                    year: 2021,
                    odometer: { value: 42100, unit: "km" },
                  },
                  // Real Carstat inspection objects ship public CDN links as external_url.
                  media: [
                    {
                      id: "m1",
                      type_key: "photo",
                      external_url: "https://v-h-r.b-cdn.net/vhr/media/real-car-1.webp",
                      local_path: "/var/private/not-public.jpg",
                      original_name: "front.jpg",
                    },
                    {
                      id: "m2",
                      type_key: "photo",
                      external_url: "https://v-h-r.b-cdn.net/vhr/media/real-car-2.webp",
                      original_name: "side.jpg",
                    },
                  ],
                  files: [
                    {
                      id: "f1",
                      type_key: "inspection_report",
                      external_url: "https://v-h-r.b-cdn.net/vhr/documents/real-report.pdf",
                      original_name: "inspection.pdf",
                      extension: "pdf",
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    ]);

    expect(out.photos).toEqual([
      "https://v-h-r.b-cdn.net/vhr/media/real-car-1.webp",
      "https://v-h-r.b-cdn.net/vhr/media/real-car-2.webp",
    ]);
    expect(out.photosHd).toEqual([
      "https://v-h-r.b-cdn.net/vhr/media/real-car-1.webp",
      "https://v-h-r.b-cdn.net/vhr/media/real-car-2.webp",
    ]);
    expect(out.otherMedia?.map((m) => m.url)).toEqual([
      "https://v-h-r.b-cdn.net/vhr/documents/real-report.pdf",
    ]);
    expect(out.otherMedia?.every((m) => m.source === "inspection")).toBe(true);
    expect(JSON.stringify(out)).not.toMatch(/\/var\/private/);
  });

  it("does not stamp KRW-scale listing prices onto Vehicle inspection mileage", () => {
    const out = normalizeCarstatVhrJsonPayloads(
      [
        {
          schema_version: 2,
          source: {
            id: 1,
            sections: [{
              type: "listings",
              items: [{
                sale_date: "2024-06-01",
                marketplace: "encar.com",
                currency: "KRW",
                // Used-car ask mistaken as odometer (≈ ₩13.3M → chart "13300k").
                odometer_km: 13_300_000,
                final_price: 13_300_000,
              }],
            }],
          },
        },
        {
          schema_version: 2,
          source: {
            id: 4,
            sections: [{
              type: "inspections",
              items: [{
                inspected_at: "2024-05-10T00:00:00Z",
                vehicle_snapshot: {
                  title: "2019 Kia Sportage",
                  make: "Kia",
                  model: "Sportage",
                  year: 2019,
                  mileage_km: 56_000,
                },
                checked_items: [
                  { result_key: "ok", part_label: "Engine" },
                  {
                    result_key: "issue",
                    part_label: "Odometer",
                    measurements: [{ id: "odometer_km", type_key: "odometer", value_number: 56_000, unit_key: "km" }],
                  },
                ],
              }],
            }],
          },
        },
      ],
      { vin: "KNAPH81ABK7123456" },
    );

    expect(out.year).toBe(2019);
    expect(out.mileageHistory?.every((m) => (m.odometer ?? 0) < 1_000_000)).toBe(true);
    expect(out.mileageHistory?.some((m) => m.odometer === 56_000)).toBe(true);
    expect(out.mileageHistory?.some((m) => m.odometer === 13_300_000)).toBe(false);
    const insp = out.serviceHistory?.find((s) => s.title === "Vehicle inspection");
    expect(insp?.mileage).toBe(56_000);
    expect(out.odometer).toBe(56_000);
  });

  it("maps inspection measurements and listing provenance extras", () => {
    const insp = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        source: {
          id: 4,
          sections: [{
            type: "inspections",
            items: [{
              inspected_at: "2026-09-08T00:00:00Z",
              vehicle_snapshot: { title: "2021 Genesis G70", year: 2021, mileage_km: 98000 },
              checked_items: [{
                result_key: "unknown",
                part_label: "Carbon monoxide emissions",
                measurements: [{ type_key: "emissions_co", value_number: 0.02, unit_key: "percent", id: "emissions_co_measurement" }],
              }],
            }],
          }],
        },
      },
    ], { vin: "KMTG341ABMU089876" });
    expect(insp.vehicleExtras?.some((x) => /0\.02/.test(x.value ?? "") && /percent/i.test(x.value ?? ""))).toBe(true);

    const listing = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        source: {
          id: 2,
          sections: [{
            type: "listings",
            items: [{
              listing_id: "DEMO-LIST-1",
              sale_date: "2026-08-12",
              created_at: "2026-07-02T09:00:00Z",
              last_seen_at: "2026-08-12T12:00:00Z",
              odometer_km: 90000,
              marketplace: "example.com",
              currency: "EUR",
              location_details: { city: "Berlin", region: "BE", country: "DE" },
            }],
          }],
        },
      },
    ], { vin: "WVWZZZ3CZCE064077" });
    expect(listing.vehicleExtras?.some((x) => /listing id/i.test(x.label ?? ""))).toBe(false);
    expect(listing.vehicleExtras?.some((x) => x.label === "First seen")).toBe(true);
    expect(listing.vehicleExtras?.some((x) => x.label === "Last seen")).toBe(true);
    expect(listing.auctionHistory?.[0]?.city).toBe("Berlin");
  });

  it("does not invent accidents from clear inspection claims (없음 / ok)", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        source: {
          id: 4,
          sections: [{
            type: "inspections",
            items: [{
              inspected_at: "2026-09-18T10:30:00Z",
              vehicle_snapshot: { title: "G70", year: 2021, mileage_km: 98583 },
              source_claims: [
                { result_key: "ok", source_label: "Accident history", description: "없음", type_key: "accident" },
                { result_key: "issue", source_label: "Simple repair history", description: "있음", type_key: "simple_repair" },
              ],
              checked_items: [
                { result_key: "ok", part_label: "Engine", description: "양호" },
                {
                  result_key: "issue",
                  part_label: "Front door left",
                  description: "Repaired or welded",
                  issue_type_keys: ["repaired", "accident_trace"],
                  accident_relevance_key: "cosmetic",
                },
              ],
            }],
          }],
        },
      },
    ], { vin: "KMTG341ABMU089876" });

    expect(out.odometer).toBe(98583);
    expect(out.model).toBe("G70");
    expect(out.make).toMatch(/Genesis|Hyundai|Kia/i);
    expect(out.accidents?.some((a) => /없음|Accident history/i.test(a.description ?? ""))).toBe(false);
    expect(out.accidents?.some((a) => /Front door left|Simple repair/i.test(a.description ?? "") || a.primaryDamage === "Front door left" || a.primaryDamage === "Simple repair history")).toBe(false);
    expect(out.vehicleExtras?.some((x) =>
      /^kr_parts_/.test(x.key ?? "") && /Front Door Left/i.test(x.value ?? ""),
    )).toBe(true);
    expect(out.vehicleExtras?.some((x) => /Simple repair/i.test(x.label ?? ""))).toBe(true);
    expect(out.vehicleExtras?.some((x) => x.label === "Accident history" && /none|clear|ok/i.test(x.value))).toBe(true);
  });

  it("does not stamp WMI Germany onto Korean inspection findings or put panels in accidents", () => {
    const out = normalizeCarstatVhrJsonPayloads(
      [
        {
          schema_version: 2,
          source: {
            id: 4,
            sections: [{
              type: "inspections",
              items: [{
                inspected_at: "2025-02-27T00:00:00Z",
                vehicle_snapshot: { title: "BMW 320d", year: 2015, mileage_km: 120000 },
                checked_items: [{
                  result_key: "issue",
                  part_label: "Front fender left",
                  description: "Replaced",
                  issue_type_keys: ["replaced", "accident_trace"],
                  accident_relevance_key: "cosmetic",
                }],
                source_claims: [{
                  type_key: "accident",
                  source_label: "Accident history",
                  description: "있음",
                  result_key: "issue",
                }],
              }],
            }],
          },
        },
        {
          schema_version: 2,
          source: {
            id: 68,
            sections: [{
              type: "korean_insurance",
              items: [{
                korea_section: "accidents_detail",
                data: {
                  items: [{
                    date: "2025-02-27",
                    center: [{ type: "1", paid: 850000, parts: 400000, labor: 300000, paint: 150000 }],
                  }],
                },
              }],
            }],
          },
        },
      ],
      { vin: "WDDHF0CB9EA796317" },
    );

    expect(out.country).toMatch(/^KR$|Korea/i);
    expect(out.accidents?.some((a) => /Front fender/i.test(`${a.description ?? ""} ${a.primaryDamage ?? ""}`))).toBe(false);
    expect(out.vehicleExtras?.some((x) =>
      /^kr_parts_/.test(x.key ?? "") && /Front Fender Left/i.test(x.value ?? ""),
    )).toBe(true);
    const moneyAccidents = (out.accidents ?? []).filter((a) => a.type === "insurance" || (a.lossAmount ?? 0) > 0);
    expect(moneyAccidents.length).toBeGreaterThanOrEqual(1);
    expect(moneyAccidents.every((a) => /^KR$/i.test(String(a.country ?? "")))).toBe(true);
    expect(moneyAccidents.some((a) => /Germany|DE\b/i.test(String(a.country ?? "")))).toBe(false);
  });

  it("maps history events into registry timeline; usage checks stay in extras", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        source: {
          id: 5,
          sections: [{
            type: "history",
            items: [{
              checked_at: "2026-08-30T00:00:00+00:00",
              vehicle_snapshot: {
                brand: "HYUNDAI",
                model: "CASPER",
                year: 2022,
                mileage_km: 75647,
                fuel_type: "Gasoline",
                title: "HYUNDAI CASPER Gasoline 1.0",
              },
              summary: { owner_change_count: 3 },
              checks: [
                { id: "flood_history", source_label: "Water/Flood Damage", result_key: "not_present" },
                { id: "total_loss_history", source_label: "Total Loss", result_key: "not_present" },
                { id: "rental_use_history", source_label: "Rental", result_key: "present" },
                { id: "business_use_history", source_label: "Business", result_key: "present" },
                { id: "government_use_history", source_label: "Government", result_key: "present" },
                { id: "special_usage_history", source_label: "Special Usage", result_key: "present" },
              ],
              events: [{
                occurred_at: "2026-03-11T00:00:00+00:00",
                type_key: "owner_change",
                source_label: "Transfer of Ownership",
                details: [{ value_text: "Personal Car", source_label: "usage" }],
              }],
            }],
          }],
        },
      },
    ], { vin: "KMHB3518BNW003977" });

    expect(out.registryHistory?.some((e) => e.title === "Transfer of Ownership")).toBe(true);
    // Usage/flag checks must not appear as fake dated timeline rows ("… · Present").
    expect(out.registryHistory?.some((e) => e.title === "Business")).toBe(false);
    expect(out.registryHistory?.some((e) => e.title === "Rental")).toBe(false);
    expect(out.registryHistory?.some((e) => e.title === "Government")).toBe(false);
    expect(out.registryHistory?.some((e) => e.title === "Special Usage")).toBe(false);
    expect(out.registryHistory?.some((e) => e.subtitle === "Present")).toBe(false);
    expect(out.vehicleExtras?.some((x) => x.label === "Business" && x.value === "Yes")).toBe(true);
    expect(out.vehicleExtras?.some((x) => x.label === "Government" && x.value === "Yes")).toBe(true);
    // Absent flood/total-loss → silent (flags only), never "Not present" timeline rows.
    expect(out.registryHistory?.some((e) => /flood|total\s*loss/i.test(e.title ?? ""))).toBe(false);
    expect(out.isFlooded).toBe(false);
    expect(out.isSalvage).toBe(false);
    expect(out.isTaxi).toBe(true);
  });

  it("formats history accident-list details without dumping raw field names", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        source: {
          id: 5,
          sections: [{
            type: "history",
            items: [{
              checked_at: "2024-05-12T00:00:00+00:00",
              vehicle_snapshot: {
                brand: "Kia",
                model: "K5",
                year: 2018,
                color: "Electric Silver",
                mileage_km: 90_000,
              },
              checks: [
                { id: "has_rent_use_record", source_label: "has_rent_use_record", result_key: "present" },
                { id: "accident_count", source_label: "accident_count", result_key: "present", source_code: "2" },
              ],
              events: [
                {
                  occurred_at: "2024-05-12T00:00:00+00:00",
                  type_key: "other_car_accident_list",
                  source_label: "other_car_accident_list",
                  details: [{
                    amount: 3,
                    component: null,
                    insurance_amount: "607만원",
                    insurance_money: true,
                    painting: true,
                    repair_estimate_amount: null,
                    reserve_amount: null,
                    repair_estimate: null,
                    wage: null,
                  }],
                },
                {
                  occurred_at: "2022-12-25T00:00:00+00:00",
                  type_key: "my_car_accident_list+my_car_current_owner_accident_list",
                  source_label: "my_car_accident_list+my_car_current_owner_accident_list",
                  details: [{
                    amount: 1,
                    insurance_amount: "98만원",
                    insurance_money: false,
                    painting: false,
                  }],
                },
                {
                  occurred_at: "2020-09-07T00:00:00+00:00",
                  type_key: "owner_change",
                  source_label: "Owner change",
                  details: [
                    { value_text: "1", source_label: "seq" },
                    { value_text: "Owner change", source_label: "type" },
                  ],
                },
                {
                  occurred_at: "2018-03-26T00:00:00+00:00",
                  type_key: "registration_change",
                  source_label: "Registration change",
                  details: [
                    { value_text: "Personal use", source_label: "usage" },
                    { value_text: "Passenger car", source_label: "body" },
                  ],
                },
              ],
            }],
          }],
        },
      },
    ], { vin: "KNAG3418BJA000001" });

    const other = out.registryHistory?.find((e) => e.title === "Other vehicle accident");
    expect(other).toBeTruthy();
    expect(other?.subtitle ?? "").not.toMatch(/insurance_amount|repair_estimate_amount|reserve_amount/);
    expect(other?.subtitle ?? "").toMatch(/Insurance payout/i);
    expect(other?.amount ?? "").toMatch(/6,?070,?000/);

    const own = out.registryHistory?.find((e) => /Own vehicle accident/i.test(e.title ?? ""));
    expect(own).toBeTruthy();
    expect(own?.subtitle ?? "").not.toMatch(/\bamount\b|\bpainting\b|\bwage\b/);

    const accidents = out.accidents ?? [];
    expect(accidents.some((a) => (a.lossAmount ?? 0) >= 6_000_000)).toBe(true);
    expect(accidents.some((a) => (a.lossAmount ?? 0) >= 900_000 && (a.lossAmount ?? 0) < 2_000_000)).toBe(true);
    expect(accidents.every((a) => !/insurance_amount|repair_estimate_amount/i.test(a.description ?? ""))).toBe(true);

    expect(out.vehicleExtras?.some((x) => x.label === "Rental use record" && x.value === "Yes")).toBe(true);
    expect(out.vehicleExtras?.some((x) => x.label === "Accident records" && x.value === "2")).toBe(true);

    const ownerEv = out.registryHistory?.find((e) => e.title === "Owner change");
    expect(ownerEv).toBeTruthy();
    // seq / type that only restates the title must not become "Detail 1/2"
    expect(ownerEv?.details ?? []).toEqual([]);
    expect(ownerEv?.subtitle ?? "").not.toMatch(/detail|^\s*1\b/i);

    const ownTitle = out.registryHistory?.find((e) =>
      /Own vehicle accident/i.test(e.title ?? "") && /current owner/i.test(e.title ?? ""),
    );
    expect(ownTitle?.title).toBe("Own vehicle accident + Accident under current owner");
  });

  it("maps spaced accident titles and drops auction bids_count from history details", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        source: {
          id: 5,
          sections: [{
            type: "history",
            items: [{
              checked_at: "2024-05-12T00:00:00+00:00",
              events: [
                {
                  occurred_at: "2024-05-12T00:00:00+00:00",
                  type_key: "my_car_accident_list",
                  source_label: "my car accident list",
                  details: [{
                    amount: 1,
                    insurance_amount: "98만원",
                    painting: false,
                    bids_count: 7,
                  }],
                },
                {
                  occurred_at: "2020-09-07T00:00:00+00:00",
                  type_key: "owner_change",
                  source_label: "Owner change",
                  details: [
                    { value_text: "1", source_label: "seq" },
                    { value_text: "Owner change", source_label: "type" },
                    { value_text: "Personal use", source_label: "usage" },
                    { value_text: "3", source_label: "bids_count" },
                  ],
                },
              ],
            }],
          }],
        },
      },
    ], { vin: "KNAG3418BJA000001" });

    const accident = out.registryHistory?.find((e) => /Own vehicle accident/i.test(e.title ?? ""));
    expect(accident?.title).toBe("Own vehicle accident");
    expect(JSON.stringify(accident?.details ?? [])).not.toMatch(/bids/i);
    expect(accident?.subtitle ?? "").not.toMatch(/bids/i);

    const owner = out.registryHistory?.find((e) => e.title === "Owner change");
    expect(owner?.subtitle).toMatch(/Personal use/i);
    expect(owner?.subtitle ?? "").not.toMatch(/bids|Owner change|^\s*1\b/i);
    expect(owner?.details?.some((d) => /bids|detail/i.test(d.label))).toBeFalsy();
    expect(owner?.details?.some((d) => d.label === "Usage")).toBe(true);
  });

  it("maps inspection body_map markers into kr_parts_* (merged, no dupes)", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        source: {
          id: 4,
          sections: [{
            type: "inspections",
            items: [{
              inspected_at: "2024-06-01T00:00:00Z",
              vehicle_snapshot: { title: "Kia K5", year: 2018, mileage_km: 80_000 },
              checked_items: [
                {
                  result_key: "issue",
                  visual_map_id: "body_map",
                  part_key: "front_bumper",
                  part_label: "Front bumper",
                  description: "Painted",
                  issue_type_keys: ["painted"],
                },
                {
                  result_key: "issue",
                  visual_map_id: "body_map",
                  part_key: "hood",
                  part_label: "Hood",
                  description: "Replaced",
                  issue_type_keys: ["replaced"],
                },
                {
                  result_key: "issue",
                  visual_map_id: "body_map",
                  // No part_label — diagram must still get a readable rear-right fender name.
                  part_key: "rear_fender_r",
                  description: "Replaced",
                  issue_type_keys: ["replaced"],
                },
                {
                  result_key: "issue",
                  block_key: "exterior",
                  part_label: "Front bumper",
                  description: "Painted again",
                  issue_type_keys: ["painted"],
                },
              ],
            }],
          }],
        },
      },
      {
        schema_version: 2,
        source: {
          id: 68,
          sections: [{
            type: "korean_insurance",
            items: [{
              korea_section: "accidents_detail",
              data: {
                items: [],
                aggregate: {
                  parts_categories: {
                    paint: ["Front bumper", "Rear bumper"],
                    replace: ["Hood"],
                  },
                },
              },
            }],
          }],
        },
      },
    ], { vin: "KNAG3418BJA000001" });

    const paint = out.vehicleExtras?.find((x) => x.key === "kr_parts_paint");
    const replace = out.vehicleExtras?.find((x) => x.key === "kr_parts_replace");
    expect(paint?.value).toMatch(/Front Bumper/i);
    expect(paint?.value).toMatch(/Rear Bumper/i);
    // Front bumper painted twice (inspection + insurance) → single entry
    expect((paint?.value ?? "").split(";").filter((p) => /front bumper/i.test(p)).length).toBe(1);
    expect(replace?.value).toMatch(/Hood/i);
    expect((replace?.value ?? "").split(";").filter((p) => /hood/i.test(p)).length).toBe(1);
    // part_key rear_fender_r → human "Rear Fender Right" (not a raw snake key)
    expect(replace?.value).toMatch(/Rear Fender Right/i);
    expect(replace?.value).not.toMatch(/rear_fender_r/i);
  });

  it("translates engine block / oil pan leak inspection extras", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        source: {
          id: 4,
          sections: [{
            type: "inspections",
            items: [{
              inspected_at: "2024-08-01T00:00:00Z",
              vehicle_snapshot: { title: "Test", year: 2020, mileage_km: 50_000 },
              checked_items: [
                {
                  id: "leak-1",
                  result_key: "issue",
                  block_key: "engine",
                  part_key: "engine_block_or_oil_pan_leak",
                  part_label: "Engine Block Or Oil Pan Leak",
                  description:
                    "실린더 블록 엔진 오일 leak 프런트 케이스 엔진 오일 leak 오일팬 엔진 오일 leak",
                  issue_type_keys: ["leak"],
                },
              ],
            }],
          }],
        },
      },
    ], { vin: "KNAG3418BJA000001" });

    const leak = out.vehicleExtras?.find(
      (x) => /oil pan|engine block/i.test(`${x.label ?? ""} ${x.key ?? ""}`),
    );
    expect(leak?.value ?? "").not.toMatch(/[가-힣]/);
    expect(leak?.value ?? "").toMatch(/Cylinder Block engine oil leak/i);
    expect(leak?.value ?? "").toMatch(/Front Case engine oil leak/i);
    expect(leak?.value ?? "").toMatch(/Oil Pan engine oil leak/i);
  });

  it("humanizes fender_rear_passenger and skips taxonomy marker extras", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        source: {
          id: 4,
          sections: [{
            type: "inspections",
            items: [{
              inspected_at: "2024-08-01T00:00:00Z",
              vehicle_snapshot: { title: "Test", year: 2020, mileage_km: 50_000 },
              checked_items: [
                {
                  id: "item-rr-fender",
                  result_key: "issue",
                  visual_map_id: "body_map",
                  part_key: "fender_rear_passenger",
                  part_label: "Rear Right Fender",
                  visual_marker_label: "fender_rear_passenger",
                  description: "Scratch",
                  issue_type_keys: ["repaired"],
                },
              ],
              conclusions: {
                evaluation_score: null,
                notes:
                  "외판 : 2 판 · 휠 스크래치: 4개 휠 · 타이어: Front 90% · Rear 90% (부품 · 작동 이상) · 누유 있음 : 실린더 블록 엔진 오일 누유 프런트 케이스 엔진 오일 누유 오일팬 엔진 오일 누유 (평가사 기타 의견) · -기타 의견 및 사진 참조- · 차 키 배터리 교환 경고 메시지 · 변속시 충격 있음 · None",
                overall_result_key: "issue",
                accident_status_key: "ok",
              },
            }],
          }],
        },
      },
    ], { vin: "KNAG3418BJA000001" });

    const markerExtras = out.vehicleExtras?.filter((x) => /marker/i.test(x.key) || /marker/i.test(x.label));
    expect(markerExtras?.some((x) => /fender_rear_passenger/i.test(String(x.value ?? "")))).toBe(false);
    expect(JSON.stringify(out.vehicleExtras ?? [])).not.toMatch(/fender_rear_passenger/);

    const repair = out.vehicleExtras?.find((x) => x.key === "kr_parts_repair");
    expect(repair?.value).toMatch(/Rear Right Fender/i);

    const summary = out.vehicleExtras?.find((x) => x.key === "inspection_summary");
    expect(summary?.value ?? "").not.toMatch(/[가-힣]/);
    expect(summary?.value ?? "").toMatch(/Exterior panels/i);
    expect(summary?.value ?? "").toMatch(/Wheel scratches/i);
    expect(summary?.value ?? "").toMatch(/Cylinder block/i);
    expect(summary?.value ?? "").not.toMatch(/\bNone\s*[—–-]\s*Issue\b/i);
  });

  it("merges auction archives + Korean insurance into one coherent report", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        source: {
          id: 1,
          sections: [{
            type: "listings",
            items: [{
              sale_date: "2026-04-15",
              final_price: 11550,
              actual_cash_value: 19700,
              marketplace: "copart.com",
              currency: "USD",
              odometer_km: 89420,
              main_damage_id: 1,
              condition_label: "run and drives",
            }],
          }],
        },
      },
      {
        schema_version: 2,
        source: {
          id: 68,
          sections: [
            { type: "korean_insurance", items: [{ korea_section: "car_info", data: { brand: "Kia", model: "K3", year: "2021", trim: "Prestige", trim_options: "ABS, Smart Key", fuel: "Gasoline" } }] },
            { type: "korean_insurance", items: [{ korea_section: "ownership", data: { owner_count: 1, owner_changes: [{ date: "2021-03-17", type: "Initial registration" }] } }] },
            { type: "korean_insurance", items: [{ korea_section: "accidents_detail", data: { items: [{ date: "2025-04-26", center: [{ paid: 6217990, parts: 100, labor: 100, paint: 100 }] }], totals: { my_damage: 8891909, other_damage: 1629590 } } }] },
            { type: "korean_insurance", items: [{ korea_section: "special_conditions", data: { flood: { count: 0 }, theft: { count: 0 }, total_loss: { count: 0 } } }] },
            { type: "korean_insurance", items: [{ korea_section: "price", data: "744~ 1 031" }] },
            { type: "korean_insurance", items: [{ korea_section: "summary", data: { total_loss: 0, theft: 0, flood: 0, my_damage_count: 4, owner_count: 1 } }] },
          ],
        },
      },
      {
        schema_version: 2,
        source: {
          id: 4,
          sections: [{
            type: "inspections",
            items: [{
              inspected_at: "2026-09-18T10:30:00Z",
              vehicle_snapshot: { title: "K3", year: 2021, mileage_km: 93000 },
              source_claims: [{ result_key: "issue", source_label: "Simple repair history", description: "있음", type_key: "simple_repair" }],
              checked_items: [{ result_key: "ok", part_label: "Engine", description: "양호" }],
            }],
          }],
        },
      },
    ], { vin: "KNAF241BEMA915413" });

    expect(out.make).toMatch(/Kia/i);
    expect(out.model).toBe("K3");
    expect(out.year).toBe(2021);
    expect(out.trim).toBe("Prestige");
    expect(out.auctionHistory?.length).toBeGreaterThan(0);
    expect(out.insuranceClaims?.some((c) => c.lossAmount === 6217990)).toBe(true);
    expect(out.accidents?.some((a) => a.type === "insurance")).toBe(true);
    expect(out.accidents?.find((a) => a.type === "insurance" && a.lossAmount === 6217990)?.severity).toBe("major");
    expect(out.registryHistory?.some((e) => e.type === "insurance" || e.type === "ownership")).toBe(true);
    expect(out.serviceHistory?.some((s) => /inspection/i.test(s.title ?? ""))).toBe(true);
    expect(out.vehicleExtras?.some((x) => x.label === "Trim options")).toBe(true);
    expect(out.vehicleExtras?.some((x) => x.label === "Korean market price")).toBe(true);
    expect(out.marketData?.currency).toBe("KRW");
    expect(out.marketData?.estimatedValue).toBe(8_875_000);
    expect(out.isFlooded).toBe(false);
    // Copart archive presence marks salvage by default.
    expect(out.isSalvage).toBe(true);
  });

  it("keeps USD market values for US-origin VINs even when Encar KRW listings exist", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        source: {
          id: 1,
          sections: [{
            type: "listings",
            items: [
              {
                sale_date: "2026-04-15",
                final_price: 11550,
                actual_cash_value: 19700,
                marketplace: "copart.com",
                currency: "USD",
                odometer_km: 89420,
              },
              {
                sale_date: "2026-08-15",
                final_price: 24000350,
                actual_cash_value: 24008500,
                marketplace: "encar.com",
                currency: "KRW",
                odometer_km: 92420,
              },
            ],
          }],
        },
      },
    ], { vin: "7FARW2H56JE022576" });

    expect(out.marketData?.currency).toBe("USD");
    expect(out.marketData?.estimatedValue).toBe(19700);
    expect(out.marketData?.lastAuctionPrice).toBe(11550);
    expect(out.country).toMatch(/United States|US/i);
  });

  it("simplifies body-map inspection accident titles", () => {
    expect(
      simplifyInspectionAccidentDescription(
        "Front fender",
        "Marked in abnormal body parts section · Body map position 31: Replaced",
      ),
    ).toBe("Front fender: Replaced");
    expect(
      simplifyInspectionAccidentDescription("Front Bumper", "Cosmetic repair"),
    ).toBe("Front Bumper: Cosmetic repair");
  });

  it("keeps estimate when paid is 0 and splits same-day insurance column events", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        source: {
          id: 68,
          sections: [{
            type: "korean_insurance",
            items: [{
              korea_section: "accidents_detail",
              data: {
                items: [
                  {
                    date: "2022-06-28",
                    center: [{ type: "2", paid: 0, estimate: 759_249, parts: 0, labor: 444, paint: 314 }],
                  },
                  {
                    date: "2021-09-26",
                    parts_description: [
                      "Door (Rear | Automatic Door) (Sheet Metal)",
                      "Door (Front Right | Automatic Door) (Sheet Metal)",
                    ],
                    left: [{ type: "2", paid: 0, estimate: 1_174_000, parts: 0, labor: 288, paint: 886 }],
                    center: [{ type: "3", paid: 0, estimate: 599_869, parts: 407, labor: 60, paint: 131 }],
                  },
                  {
                    date: "2015-02-08",
                    center: [{ type: "1", paid: 1_954_000, estimate: 0, parts: 0, labor: 0, paint: 0 }],
                  },
                ],
              },
            }],
          }],
        },
      },
    ], { vin: "KNADN412BB6123456" });

    const jun = out.insuranceClaims?.find((c) => c.date === "2022-06-28");
    expect(jun?.lossAmount).toBe(759_249);
    expect(jun?.type).toBe("insurance_third_party_own_damage");
    // Sub-₩2,000 column crumbs are dropped (they render as $0/$1 noise).
    expect(jun?.laborCost).toBeNull();
    expect(jun?.paintingCost).toBeNull();

    const sep = out.insuranceClaims?.filter((c) => c.date === "2021-09-26") ?? [];
    expect(sep).toHaveLength(2);
    expect(sep.some((c) => c.type === "insurance_third_party_own_damage" && c.lossAmount === 1_174_000)).toBe(true);
    expect(sep.some((c) => c.type === "insurance_third_party" && c.lossAmount === 599_869)).toBe(true);
    expect(sep.some((c) => /Door \(Rear/i.test(c.description ?? ""))).toBe(true);

    // Same calendar day = one accident card (column legs stay on insuranceClaims).
    const sepAccidents = (out.accidents ?? []).filter((a) => a.date === "2021-09-26");
    expect(sepAccidents).toHaveLength(1);
    expect(sepAccidents[0]?.lossAmount).toBe(1_174_000 + 599_869);

    const feb = out.insuranceClaims?.find((c) => c.date === "2015-02-08");
    expect(feb?.lossAmount).toBe(1_954_000);
    expect(feb?.type).toBe("insurance_own_damage");
  });

  it("never shows two Korean insurance accident cards on the same day", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        source: {
          id: 68,
          sections: [{
            type: "korean_insurance",
            items: [{
              korea_section: "accidents_detail",
              data: {
                items: [{
                  date: "2023-04-11",
                  left: [{ type: "1", paid: 800_000, estimate: 0, parts: 400_000, labor: 200_000, paint: 200_000 }],
                  center: [{ type: "2", paid: 500_000, estimate: 0, parts: 0, labor: 0, paint: 0 }],
                  right: [{ type: "1", paid: 800_000, estimate: 0, parts: 400_000, labor: 200_000, paint: 200_000 }],
                }],
              },
            }],
          }],
        },
      },
    ], { vin: "KNADN412BB6123456" });

    const day = (out.accidents ?? []).filter((a) => a.date === "2023-04-11");
    expect(day).toHaveLength(1);
    // Duplicate left/right identical legs collapsed; distinct center still summed once.
    expect(day[0]?.lossAmount).toBe(800_000 + 500_000);
    expect(out.insuranceClaims?.filter((c) => c.date === "2023-04-11")).toHaveLength(2);
  });

  it("keeps KR as catalog country for EU WMI cars with real Korean insurance", () => {
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        vin: "WDDHF0CB9EA796317",
        source: {
          id: 68,
          sections: [
            {
              type: "korean_insurance",
              items: [{
                korea_section: "accidents_detail",
                data: {
                  items: [{
                    date: "2021-06-15",
                    center: [{ type: "1", paid: 850000, parts: 400000, labor: 300000, paint: 150000 }],
                  }],
                },
              }],
            },
          ],
        },
      },
    ], { vin: "WDDHF0CB9EA796317" });

    expect(out.country).toMatch(/^KR$|Korea/i);
    expect(out.accidents?.length).toBeGreaterThanOrEqual(1);
  });

  it("sets KR catalog country for NA WMI cars with real Korean insurance (export)", () => {
    const out = normalizeCarstatVhrJsonPayloads(
      [
        {
          schema_version: 2,
          source: {
            id: 68,
            sections: [
              {
                type: "korean_insurance",
                items: [
                  {
                    korea_section: "export_declaration",
                    data: {
                      status: "done",
                      data: {
                        export_date: "2026-02-01",
                        model_name: "Passat",
                        fuel_name: "Gasoline",
                        mileage: 106526,
                        is_total_loss: false,
                      },
                    },
                  },
                  {
                    korea_section: "mileage",
                    data: {
                      list: [
                        { date: "2025-04-18", km: "93000", source: "Car insurance company" },
                      ],
                    },
                  },
                ],
              },
            ],
          },
        },
      ],
      { vin: "1VWZZZA3ZFC082483" },
    );

    expect(out.country).toMatch(/^KR$|Korea/i);
    expect(out.mileageHistory?.some((m) => m.source === "Export declaration" || m.source === "Car insurance company")).toBe(true);
    expect(out.registryHistory?.some((e) => e.type === "export")).toBe(true);
  });

  it("drops Archive Alpha/Beta listing mileage when Korean insurance mileage exists", () => {
    const out = normalizeCarstatVhrJsonPayloads(
      [
        {
          schema_version: 2,
          source: {
            id: 2,
            name: "Archive Alpha",
            sections: [
              {
                type: "listings",
                items: [{
                  marketplace: "US auction",
                  sale_date: "2024-01-10",
                  odometer_km: 45000,
                  final_bid: 12000,
                  currency: "USD",
                }],
              },
            ],
          },
        },
        {
          schema_version: 2,
          source: {
            id: 68,
            name: "Korean Insurance History",
            sections: [
              {
                type: "korean_insurance",
                items: [
                  {
                    korea_section: "mileage",
                    data: {
                      list: [
                        { date: "2025-04-18", km: "93000", source: "Car insurance company" },
                        { date: "2024-04-15", km: "75383", source: "Car insurance company" },
                      ],
                    },
                  },
                  {
                    korea_section: "export_declaration",
                    data: {
                      status: "done",
                      data: {
                        export_date: "2026-02-01",
                        mileage: 106526,
                        is_total_loss: false,
                      },
                    },
                  },
                ],
              },
            ],
          },
        },
      ],
      { vin: "KNAF241BEMA915413" },
    );

    expect(out.mileageHistory?.some((m) => /us\s*auction/i.test(String(m.source ?? "")))).toBe(false);
    expect(out.mileageHistory?.some((m) => m.odometer === 45000)).toBe(false);
    expect(out.mileageHistory?.some((m) => m.odometer === 93000 && /insurance/i.test(String(m.source ?? "")))).toBe(true);
    expect(out.mileageHistory?.some((m) => m.odometer === 106526 && m.source === "Export declaration")).toBe(true);
    expect(out.odometer).toBe(106526);
  });

  it("never marks Carstat reports stolen from KR theft counts or history checks", () => {
    const out = normalizeCarstatVhrJsonPayloads(
      [
        {
          schema_version: 2,
          source: {
            id: 68,
            sections: [
              {
                type: "korean_insurance",
                items: [{
                  korea_section: "special_conditions",
                  data: {
                    flood: { count: 0 },
                    theft: { count: 2, date: "2022-06-01" },
                    total_loss: { count: 0 },
                  },
                }],
              },
              {
                type: "korean_insurance",
                items: [{ korea_section: "summary", data: { theft: 2, total_loss: 0, flood: 0 } }],
              },
              {
                type: "history",
                items: [{
                  checked_at: "2026-01-15",
                  checks: [
                    { id: "theft_history", source_label: "Theft", result_key: "present" },
                    { id: "anti_theft", source_label: "Anti-theft system", result_key: "present" },
                  ],
                }],
              },
            ],
          },
        },
      ],
      { vin: "KNAF241BEMA915413" },
    );

    expect(out.isStolen).toBe(false);
    expect(out.registryHistory?.some((e) => e.type === "theft")).toBe(false);
  });

  it("collapses duplicate total_loss accidents from special_conditions + export + history", () => {
    const out = normalizeCarstatVhrJsonPayloads(
      [
        {
          schema_version: 2,
          source: {
            id: 68,
            sections: [
              {
                type: "korean_insurance",
                items: [{
                  korea_section: "special_conditions",
                  data: {
                    flood: { count: 0 },
                    theft: { count: 0 },
                    total_loss: { count: 1, date: "2024-03-10" },
                  },
                }],
              },
              {
                type: "korean_insurance",
                items: [{
                  korea_section: "export_declaration",
                  data: {
                    status: "done",
                    data: {
                      export_date: "2026-02-01",
                      is_total_loss: true,
                      total_loss_description: "Economic total loss",
                      mileage: 100000,
                    },
                  },
                }],
              },
              {
                type: "history",
                items: [{
                  checked_at: "2026-03-01",
                  checks: [
                    { id: "total_loss_history", source_label: "Total Loss", result_key: "present" },
                  ],
                }],
              },
            ],
          },
        },
      ],
      { vin: "KNAF241BEMA915413" },
    );

    const totalLossAccidents = (out.accidents ?? []).filter((a) => a.type === "total_loss");
    expect(totalLossAccidents).toHaveLength(1);
    expect(totalLossAccidents[0]?.date).toBe("2024-03-10");
    expect(out.isSalvage).toBe(true);
    expect(out.isStolen).toBe(false);
  });

  it("skips listing photos from a different VIN", () => {
    const out = normalizeCarstatVhrJsonPayloads(
      [
        {
          schema_version: 2,
          source: {
            id: 1,
            sections: [
              {
                type: "listings",
                items: [
                  {
                    vin: "1HGCM82633A004352",
                    marketplace: "Copart",
                    sale_date: "2024-06-01",
                    odometer_km: 80000,
                    final_bid: 5000,
                    currency: "USD",
                    images: ["https://v-h-r.b-cdn.net/vhr/media/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.webp"],
                    main_img: "https://v-h-r.b-cdn.net/vhr/media/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.webp",
                  },
                  {
                    vin: "5YJSA1E26HF000001",
                    marketplace: "Copart",
                    sale_date: "2024-07-01",
                    odometer_km: 40000,
                    final_bid: 9000,
                    currency: "USD",
                    images: ["https://v-h-r.b-cdn.net/vhr/media/cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc.webp"],
                  },
                ],
              },
            ],
          },
        },
      ],
      { vin: "5YJSA1E26HF000001" },
    );

    expect(out.photos?.some((p) => p.includes("cccc"))).toBe(true);
    expect(out.photos?.some((p) => p.includes("aaaa") || p.includes("bbbb"))).toBe(false);
    expect(out.odometer).toBe(40000);
  });

  it("drops inspection 완전무사고 extras when insurance accidents exist", () => {
    const out = normalizeCarstatVhrJsonPayloads(
      [
        {
          schema_version: 2,
          source: {
            id: 4,
            sections: [
              {
                type: "inspections",
                items: [
                  {
                    vin: "KMHXX00XXXX000001",
                    inspected_at: "2023-01-10",
                    source_claims: [
                      {
                        id: "nah",
                        type_key: "no_accident_history",
                        source_label: "Accident history",
                        description: "완전무사고",
                        result_key: "ok",
                      },
                    ],
                    checked_items: [
                      {
                        id: "p1",
                        part_key: "101700",
                        visual_map_id: "body_map",
                        result_key: "issue",
                        issue_type_keys: ["repair"],
                        description: "repaired",
                      },
                    ],
                  },
                ],
              },
            ],
          },
        },
        {
          schema_version: 2,
          source: {
            id: 68,
            sections: [
              {
                type: "korean_insurance",
                items: [
                  {
                    korea_section: "accidents_detail",
                    data: {
                      items: [
                        {
                          date: "2022-07-12",
                          left: [{ type: "2", paid: 1_218_537 }],
                        },
                      ],
                    },
                  },
                ],
              },
            ],
          },
        },
      ],
      { vin: "KMHXX00XXXX000001" },
    );

    expect(out.accidents?.some((a) => a.date === "2022-07-12")).toBe(true);
    const extrasBlob = JSON.stringify(out.vehicleExtras ?? []);
    expect(extrasBlob).not.toMatch(/no_accident_history|Accident history|완전무사고|None recorded/i);
    expect(extrasBlob).not.toMatch(/101700/);
  });

  it("translates Korean body type and color", () => {
    const out = normalizeCarstatVhrJsonPayloads(
      [
        {
          schema_version: 2,
          source: {
            id: 68,
            sections: [
              {
                type: "korean_insurance",
                items: [
                  {
                    korea_section: "car_info",
                    data: { body: "세단", brand: "Kia", model: "K5", year: 2020 },
                  },
                  {
                    korea_section: "export_declaration",
                    data: {
                      status: "done",
                      data: {
                        export_date: "2024-01-01",
                        color_name: "버니나 Gray",
                        mileage: 50000,
                      },
                    },
                  },
                ],
              },
            ],
          },
        },
      ],
      { vin: "KMHXX00XXXX000002" },
    );

    expect(out.bodyType?.toLowerCase()).toContain("sedan");
    expect(out.color?.toLowerCase()).toContain("vanilla");
    expect(out.color).not.toMatch(/버니나/);
    expect(out.bodyType).not.toMatch(/세단/);
  });

  it("drops VHR recall campaigns that only echo the date as Description", () => {
    const defect =
      "Recall due to the possibility of coolant leakage inside the exhaust gas recirculation cooler, which may result in limited engine output.";
    const out = normalizeCarstatVhrJsonPayloads([
      {
        schema_version: 2,
        vin: "WBAXXXXXXXX000001",
        language: "en",
        source: {
          id: 2,
          sections: [
            {
              type: "vehicles",
              items: [{ year: 2018, title: "2018 BMW 520d", make: "BMW", model: "520d" }],
            },
            {
              type: "korean_insurance",
              items: [{
                korea_section: "recall_campaigns",
                data: {
                  status: "done",
                  data: [
                    {
                      date: "2021-11-29",
                      title: "Recall",
                      description: "November 29, 2021",
                    },
                    {
                      date: "2021-11-01",
                      title: "Recall",
                      description: defect,
                    },
                    {
                      date: "2020-05-10",
                      title: "Recall campaign",
                      // status-only fallback must not create a card
                    },
                  ],
                },
              }],
            },
          ],
        },
      },
    ], { vin: "WBAXXXXXXXX000001" });

    expect(out.recallHistory).toHaveLength(1);
    expect(out.recallHistory?.[0]?.subtitle).toContain("coolant leakage");
    expect(out.recallHistory?.[0]?.details?.some((d) => /November 29, 2021/.test(d.value))).toBe(false);
  });

  it("extracts only explicit registry km — not dates, years, or won amounts", () => {
    expect(extractExplicitRegistryMileageKm("종합검사(경과) · 주행거리 66,075km")).toBe(66_075);
    expect(extractExplicitRegistryMileageKm("정기검사 · 주행거리 49,837km")).toBe(49_837);
    expect(extractExplicitRegistryMileageKm("Driving distance 61,074 km")).toBe(61_074);
    expect(extractExplicitRegistryMileageKm("주행거리 34,020")).toBe(34_020);

    expect(extractExplicitRegistryMileageKm("February 2020")).toBeNull();
    expect(extractExplicitRegistryMileageKm("미가입 기간: 2016년 12월 ~ 2018년 06월")).toBeNull();
    expect(extractExplicitRegistryMileageKm("총 461만원")).toBeNull();
    expect(extractExplicitRegistryMileageKm("서울특별시 강남구")).toBeNull();
    expect(extractExplicitRegistryMileageKm("2018-06-15")).toBeNull();
    expect(extractExplicitRegistryMileageKm("2020")).toBeNull();

    expect(
      historyEventMileageKm(
        [{ label: "Driving distance during inspection", value: "66,075" }],
        null,
        "Car inspection completed",
      ),
    ).toBe(66_075);
    expect(
      historyEventMileageKm(
        [{ label: "Date of change", value: "2018-06-15" }],
        "February 2020",
        "Owner change",
      ),
    ).toBeNull();
    expect(
      historyEventMileageKm(
        [{ label: "Insurance payout", value: "461만원" }],
        "총 461만원",
        "Own vehicle accident",
      ),
    ).toBeNull();
  });
});
