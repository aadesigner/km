/**
 * Map Korea repair-part / accident text onto body zones for the damage diagram.
 * Handles inspection + insurance `kr_parts_*` extras (any word order).
 */

export type DamageSeverity = "paint" | "repair" | "replace" | "sheet_metal";

export type CarDamageZoneId =
  | "front_bumper"
  | "grille"
  | "hood"
  | "front_fender_l"
  | "front_fender_r"
  | "front_door_l"
  | "front_door_r"
  | "rear_door_l"
  | "rear_door_r"
  | "rear_fender_l"
  | "rear_fender_r"
  | "side_sill_l"
  | "side_sill_r"
  | "rear_bumper"
  | "trunk"
  | "roof"
  | "glass";

export type CarDamageHit = {
  zone: CarDamageZoneId;
  severity: DamageSeverity;
  labels: string[];
};

const SEVERITY_RANK: Record<DamageSeverity, number> = {
  paint: 1,
  repair: 2,
  replace: 3,
  sheet_metal: 4,
};

/** Explicit zone / part_key tokens → zone (after underscore normalization). */
const DIRECT_ZONE_ALIASES: Record<string, CarDamageZoneId> = {
  front_bumper: "front_bumper",
  rear_bumper: "rear_bumper",
  grille: "grille",
  hood: "hood",
  bonnet: "hood",
  trunk: "trunk",
  tailgate: "trunk",
  roof: "roof",
  glass: "glass",
  windshield: "glass",
  front_fender_l: "front_fender_l",
  front_fender_r: "front_fender_r",
  front_fender_left: "front_fender_l",
  front_fender_right: "front_fender_r",
  left_front_fender: "front_fender_l",
  right_front_fender: "front_fender_r",
  front_left_fender: "front_fender_l",
  front_right_fender: "front_fender_r",
  rear_fender_l: "rear_fender_l",
  rear_fender_r: "rear_fender_r",
  rear_fender_left: "rear_fender_l",
  rear_fender_right: "rear_fender_r",
  left_rear_fender: "rear_fender_l",
  right_rear_fender: "rear_fender_r",
  rear_left_fender: "rear_fender_l",
  rear_right_fender: "rear_fender_r",
  rear_quarter_l: "rear_fender_l",
  rear_quarter_r: "rear_fender_r",
  quarter_panel_l: "rear_fender_l",
  quarter_panel_r: "rear_fender_r",
  front_door_l: "front_door_l",
  front_door_r: "front_door_r",
  front_door_left: "front_door_l",
  front_door_right: "front_door_r",
  left_front_door: "front_door_l",
  right_front_door: "front_door_r",
  rear_door_l: "rear_door_l",
  rear_door_r: "rear_door_r",
  rear_door_left: "rear_door_l",
  rear_door_right: "rear_door_r",
  left_rear_door: "rear_door_l",
  right_rear_door: "rear_door_r",
  side_sill_l: "side_sill_l",
  side_sill_r: "side_sill_r",
};

function norm(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/[_./|·-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function severityFromBlob(blob: string, categoryHint?: string | null): DamageSeverity {
  const c = norm(categoryHint ?? "");
  const b = `${c} ${blob}`;
  if (/sheet\s*metal|판금/.test(b)) return "sheet_metal";
  if (/replac|교환|교체/.test(b)) return "replace";
  if (/overhaul|수리|repair\b/.test(b) && !/surface repair|painting|도장/.test(b)) return "repair";
  if (/paint|도장|painted|primer/.test(b)) return "paint";
  if (/detach|removable|탈착/.test(b)) return "repair";
  if (c.includes("sheet")) return "sheet_metal";
  if (c.includes("replace")) return "replace";
  if (c.includes("repair")) return "repair";
  if (c.includes("paint")) return "paint";
  return "repair";
}

function sideFromBlob(blob: string): "l" | "r" | "both" {
  // Parenthetical sides first: "(right)", "(R)", "(L)"
  if (/\(\s*(right|r|rh)\s*\)/i.test(blob)) return "r";
  if (/\(\s*(left|l|lh)\s*\)/i.test(blob)) return "l";
  if (/\b(left|lh|driver.?side|운전석|좌측)\b/.test(blob) || /(?:^|[\s])좌(?:[\s]|$)/.test(blob)) {
    return "l";
  }
  if (/\b(right|rh|passenger.?side|조수석|우측)\b/.test(blob) || /(?:^|[\s])우(?:[\s]|$)/.test(blob)) {
    return "r";
  }
  // Trailing single-letter side from part keys: "rear fender r"
  if (/\b(fender|door|bumper|sill|quarter|wing)\s+r\b/.test(blob)) return "r";
  if (/\b(fender|door|bumper|sill|quarter|wing)\s+l\b/.test(blob)) return "l";
  return "both";
}

/** Front vs rear — word order agnostic ("rear right fender", "right rear door"). */
function longitudinalFromBlob(blob: string): "front" | "rear" | null {
  const hasFront = /\b(front|앞|프론트)\b/.test(blob);
  // Quarter panels are rear body; "back panel" is trunk (handled separately).
  const hasRear = /\b(rear|back|뒤|리어|쿼터|quarter)\b/.test(blob);
  if (hasRear && !hasFront) return "rear";
  if (hasFront && !hasRear) return "front";
  if (hasFront && hasRear) {
    const frontIdx = blob.search(/\b(front|앞|프론트)\b/);
    const rearIdx = blob.search(/\b(rear|back|뒤|리어|쿼터|quarter)\b/);
    if (frontIdx >= 0 && rearIdx >= 0) return rearIdx > frontIdx ? "rear" : "front";
  }
  return null;
}

function sidedZones(
  side: "l" | "r" | "both",
  left: CarDamageZoneId,
  right: CarDamageZoneId,
): CarDamageZoneId[] {
  if (side === "l") return [left];
  if (side === "r") return [right];
  return [left, right];
}

function directZoneFromBlob(blob: string): CarDamageZoneId | null {
  const compact = blob.replace(/\s+/g, "_");
  if (DIRECT_ZONE_ALIASES[compact]) return DIRECT_ZONE_ALIASES[compact]!;
  // Compact without spaces already handled; also try spaced → underscored tokens present as whole phrase
  for (const [alias, zone] of Object.entries(DIRECT_ZONE_ALIASES)) {
    const spaced = alias.replace(/_/g, " ");
    if (blob === spaced || blob === alias) return zone;
  }
  return null;
}

/** Exported for tests — map one part label to diagram zone(s). */
export function zonesForPart(text: string): CarDamageZoneId[] {
  const b = norm(text);
  if (!b) return [];

  const direct = directZoneFromBlob(b);
  if (direct) return [direct];

  // Hardware / sensors — never paint the whole door for a handle, etc.
  if (
    /\b(handle|hinge|molding|tpms|sensor|reflector|wiper)\b/.test(b)
    && !/\b(fender|bumper|quarter|hood|trunk|grille|wing|sill|rocker)\b/.test(b)
  ) {
    return [];
  }

  // Skip tiny non-body bits that clutter the diagram
  if (
    /trim(?! options)|wheel|tire|lamp|light|glass \(left\)|glass \(right\)|quarter glass|number light/.test(
      b,
    )
    && !/door|bumper|fender|quarter|trunk|hood|bonnet|grille|side step|bumper cover|wing/.test(b)
  ) {
    if (/head\s*lamp|headlight/.test(b)) {
      return sidedZones(sideFromBlob(b), "front_fender_l", "front_fender_r");
    }
    if (/rear combination|tail\s*lamp|rear lamp/.test(b)) {
      return sidedZones(sideFromBlob(b), "rear_fender_l", "rear_fender_r");
    }
    return [];
  }

  if (/radiator grille|grille|그릴/.test(b)) return ["grille"];
  if (/bonnet|hood|후드|본넷/.test(b)) return ["hood"];
  if (/trunk|boot|트렁크|tailgate|테일게이트|테일 게이트/.test(b)) return ["trunk"];
  if (/back\s*panel|backdoor/.test(b)) return ["trunk"];
  if (/roof|루프|sunroof/.test(b)) return ["roof"];
  if (/windshield|windscreen|rear window|유리/.test(b) && !/door glass/.test(b)) return ["glass"];

  const side = sideFromBlob(b);
  const long = longitudinalFromBlob(b);

  // Bumpers — word-order agnostic ("rear right bumper", "bumper rear")
  if (/\bbumper\b|범퍼/.test(b)) {
    if (long === "rear") return ["rear_bumper"];
    return ["front_bumper"];
  }

  if (/side step|사이드.?스텝|sill|rocker/.test(b)) {
    return sidedZones(side, "side_sill_l", "side_sill_r");
  }

  // Doors — do not require contiguous "rear door" (fails on "Rear right door").
  if (/\bdoor\b|도어/.test(b) && !/tailgate|trunk/.test(b)) {
    if (long === "rear") return sidedZones(side, "rear_door_l", "rear_door_r");
    return sidedZones(side, "front_door_l", "front_door_r");
  }

  // Fenders / quarters — "Rear right fender" must not fall through to front.
  if (/\bfender\b|펜더|휀다|wing|quarter|쿼터/.test(b)) {
    if (long === "rear" || /\bquarter\b|쿼터/.test(b)) {
      return sidedZones(side, "rear_fender_l", "rear_fender_r");
    }
    return sidedZones(side, "front_fender_l", "front_fender_r");
  }

  return [];
}

function categoryHintFromKeyOrLabel(key?: string | null, label?: string | null): string | null {
  const blob = `${key ?? ""} ${label ?? ""}`.toLowerCase();
  if (/sheet_metal|sheet metal/.test(blob)) return "sheet_metal";
  if (/replace/.test(blob)) return "replace";
  if (/paint/.test(blob)) return "paint";
  if (/repair|detach|other/.test(blob)) return "repair";
  return null;
}

function splitPartItems(value: string): string[] {
  return value
    .split(/;|\n|\|\s*/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s.replace(/\s*\(\+\d+\s*more\)\s*$/i, "").trim())
    .filter(Boolean);
}

/**
 * Display + dedupe key for repair-part chips on the body diagram.
 * Carstat often repeats the same panel across paint/repair/replace rows
 * ("Trunk interior (repair)" ×3) and glues actions ("tailgateRepaired").
 */
export function normalizeDamagePartLabel(raw: string): string {
  let s = raw.trim();
  s = s.replace(
    /([a-zA-Z/])(Repaired|Replaced|Painted|Overhauled|Repainted|Replacement)\b/g,
    "$1 $2",
  );
  s = s.replace(
    /\s*\((?:replace(?:ment)?|repair(?:ed)?|painting|paint|sheet\s*metal|overhaul|detach(?:able)?|removable)\)\s*/gi,
    " ",
  );
  s = s.replace(/\s+/g, " ").trim();
  return s;
}

function partDedupeKey(label: string): string {
  return normalizeDamagePartLabel(label).toLowerCase();
}

export function parseCarDamageFromRepairExtras(
  extras: Array<{ key?: string | null; label?: string | null; value?: string | null }> | null | undefined,
): CarDamageHit[] {
  if (!Array.isArray(extras) || extras.length === 0) return [];

  const byZone = new Map<CarDamageZoneId, CarDamageHit>();

  const bump = (zone: CarDamageZoneId, severity: DamageSeverity, label: string) => {
    const display = normalizeDamagePartLabel(label);
    if (!display) return;
    const key = partDedupeKey(display);
    const existing = byZone.get(zone);
    if (!existing) {
      byZone.set(zone, { zone, severity, labels: [display] });
      return;
    }
    if (SEVERITY_RANK[severity] > SEVERITY_RANK[existing.severity]) {
      existing.severity = severity;
    }
    if (!existing.labels.some((l) => partDedupeKey(l) === key)) {
      existing.labels.push(display);
    }
  };

  for (const row of extras) {
    if (!row || typeof row !== "object") continue;
    const key = typeof row.key === "string" ? row.key : "";
    const label = typeof row.label === "string" ? row.label : "";
    const value = typeof row.value === "string" ? row.value : "";
    if (!value.trim()) continue;
    if (!/kr_parts_|repair parts|all repaired/i.test(`${key} ${label}`)) continue;
    if (/kr_parts_all|all repaired/i.test(`${key} ${label}`)) continue; // prefer category rows
    const hint = categoryHintFromKeyOrLabel(key, label);
    for (const item of splitPartItems(value)) {
      const severity = severityFromBlob(item, hint);
      for (const zone of zonesForPart(item)) {
        bump(zone, severity, item);
      }
    }
  }

  return [...byZone.values()].sort((a, b) => a.zone.localeCompare(b.zone));
}

export const DAMAGE_SEVERITY_META: Record<
  DamageSeverity,
  { titleKey: string; fill: string; stroke: string; glow: string; hatch: string }
> = {
  paint: {
    titleKey: "damage_severity_paint",
    fill: "rgba(253, 230, 138, 0.85)",
    stroke: "rgba(217, 119, 6, 1)",
    glow: "rgba(251, 191, 36, 0.35)",
    hatch: "#d97706",
  },
  repair: {
    titleKey: "damage_severity_repair",
    fill: "rgba(254, 202, 202, 0.9)",
    stroke: "rgba(239, 68, 68, 1)",
    glow: "rgba(248, 113, 113, 0.35)",
    hatch: "#ef4444",
  },
  replace: {
    titleKey: "damage_severity_replace",
    fill: "rgba(228, 228, 231, 0.95)",
    stroke: "rgba(113, 113, 122, 1)",
    glow: "rgba(161, 161, 170, 0.35)",
    hatch: "#71717a",
  },
  sheet_metal: {
    titleKey: "damage_severity_sheet_metal",
    fill: "rgba(254, 205, 211, 0.9)",
    stroke: "rgba(225, 29, 72, 1)",
    glow: "rgba(251, 113, 133, 0.35)",
    hatch: "#e11d48",
  },
};
