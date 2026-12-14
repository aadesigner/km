/**
 * Map Carstat local-report inspection / Encar panel damage into kr_parts_* extras
 * so the same body diagram UI as VHR can render when panel data is present.
 *
 * Sources (when available on local-report):
 * - vehicle/lot `inspections[]` checked_items (Carstat standardized inspection)
 * - `details.inspect.body_panels[]` ({ part, action })
 * - `details.inspect.panels` / `inspect_outer.panels` map ({ hood: "repainted" })
 * - Encar-style `panels[]` / `outers[]` with panel/work/codes
 *
 * Never invents panels from accident_summary yes/no flags alone.
 */

import {
  humanizeInspectionPartKey,
  isInspectionTaxonomyKey,
} from "./carstatVhrRuTranslate.js";

export type RepairPartCategory = "paint" | "repair" | "replace" | "sheet_metal";

export type RepairPartExtra = {
  key?: string | null;
  label: string;
  value: string;
  observedAt?: string | null;
};

function str(v: unknown): string | null {
  if (v == null) return null;
  if (typeof v === "string") {
    const t = v.trim();
    return t || null;
  }
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
}

function titleCaseLabel(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return null;
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

function isNumericPartCode(raw: string): boolean {
  return /^\d{3,}$/.test(raw.trim()) || /^P\d{2,}$/i.test(raw.trim());
}

export function repairPartCategoryFromAction(
  issueTypes: Array<string | null | undefined>,
  description?: string | null,
): RepairPartCategory {
  const blob = [...issueTypes, description ?? ""].filter(Boolean).join(" ").toLowerCase();
  if (/sheet\s*metal|판금|weld|beaten|\bw\b/.test(blob)) return "sheet_metal";
  if (/replac|교환|교체|\bx\b|change/.test(blob)) return "replace";
  if (/paint|도색|도장|repaint|painted|\ba\b|scratch/.test(blob)) return "paint";
  return "repair";
}

function normalizePartName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (isInspectionTaxonomyKey(trimmed) || /_/.test(trimmed)) {
    return humanizeInspectionPartKey(trimmed);
  }
  return titleCaseLabel(trimmed) ?? trimmed;
}

/** Merge part names into kr_parts_* without duplicating. */
export function pushRepairPartExtra(
  extras: RepairPartExtra[],
  category: RepairPartCategory,
  partName: string,
  observedAt: string | null = null,
): void {
  if (isNumericPartCode(partName)) return;
  const part = normalizePartName(partName);
  if (!part || part.length < 2 || isNumericPartCode(part)) return;
  const key = `kr_parts_${category}`;
  const label = `Repair parts · ${titleCaseLabel(category) ?? category}`;
  const partKey = part.toLowerCase();
  const existing = extras.find((e) => e.key === key);
  if (existing) {
    const parts = String(existing.value ?? "")
      .split(/\s*;\s*/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.some((p) => p.toLowerCase() === partKey)) return;
    parts.push(part);
    existing.value = parts.join("; ");
    if (observedAt && !existing.observedAt) existing.observedAt = observedAt;
    return;
  }
  extras.push({ key, label, value: part, observedAt });
}

const BODY_PANEL_NAME_RE =
  /bumper|fender|door|hood|bonnet|trunk|tailgate|grille|quarter|sill|roof|panel|mirror|lamp|light|lid|spoiler|rocker|pillar|wheel\s*arch|radiator|support|wing|휀더|펜더|도어|본넷|후드|범퍼|트렁크/;

function isOriginalOrCleanAction(action: string | null | undefined): boolean {
  const a = (action ?? "").toLowerCase();
  if (!a) return true;
  return /^(original|ok|none|normal|good|n\/?a|없음|양호|정상|무)$/i.test(a)
    || /no\s*(damage|issue|repair)/i.test(a);
}

function isInspectionBodyDamageItem(row: Record<string, unknown>): boolean {
  const mapId = str(row.visual_map_id)?.toLowerCase() ?? "";
  const block = str(row.block_key)?.toLowerCase() ?? "";
  const partKey = str(row.part_key)?.toLowerCase() ?? "";
  const partLabel = str(row.part_label)?.toLowerCase() ?? "";
  const issueTypes = Array.isArray(row.issue_type_keys)
    ? row.issue_type_keys.map((x) => str(x)).filter(Boolean)
    : [];
  if (mapId === "body_map" || mapId.includes("body")) return true;
  if (block === "exterior" && issueTypes.some((t) => /repair|replac|paint|accident|weld/i.test(t ?? ""))) {
    return true;
  }
  if (/^(body_|front_|rear_|left_|right_)/.test(partKey)) return true;
  if (BODY_PANEL_NAME_RE.test(partKey) || BODY_PANEL_NAME_RE.test(partLabel)) return true;
  if (
    issueTypes.some((t) => /accident|paint|replac|repair|weld|sheet/i.test(t ?? ""))
    && BODY_PANEL_NAME_RE.test(`${partKey} ${partLabel}`)
  ) {
    return true;
  }
  return false;
}

function pushFromCheckedItem(extras: RepairPartExtra[], row: Record<string, unknown>, observedAt: string | null) {
  const result = str(row.result_key)?.toLowerCase() ?? "";
  if (result === "ok" || result === "pass" || result === "not_checked" || result === "not_applicable" || result === "not_equipped") {
    return;
  }
  // issue / fail / unknown-with-issue-types
  if (result && result !== "issue" && result !== "fail" && result !== "unknown") {
    // Still allow when issue types clearly say repair/replace/paint
    const types = Array.isArray(row.issue_type_keys) ? row.issue_type_keys : [];
    if (!types.some((t) => /repair|replac|paint|weld|sheet|accident/i.test(String(t ?? "")))) {
      return;
    }
  }
  if (!isInspectionBodyDamageItem(row)) return;

  const issueTypes = Array.isArray(row.issue_type_keys)
    ? row.issue_type_keys.map((x) => str(x)).filter(Boolean)
    : [];
  const desc = str(row.description) ?? str(row.source_label);
  const partCandidate = str(row.part_label) ?? str(row.part_key) ?? str(row.visual_marker_label);
  if (!partCandidate) return;
  const partName = isInspectionTaxonomyKey(partCandidate)
    ? humanizeInspectionPartKey(partCandidate)
    : partCandidate;
  pushRepairPartExtra(
    extras,
    repairPartCategoryFromAction(issueTypes, desc),
    partName,
    observedAt,
  );
}

function collectInspections(raw: Record<string, unknown>, lots: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  const pushList = (v: unknown) => {
    if (!Array.isArray(v)) return;
    for (const item of v) {
      if (item && typeof item === "object" && !Array.isArray(item)) {
        out.push(item as Record<string, unknown>);
      }
    }
  };
  pushList(raw.inspections);
  pushList(raw.inspection);
  for (const lot of lots) {
    pushList(lot.inspections);
    pushList(lot.inspection);
    const details = (lot.details ?? {}) as Record<string, unknown>;
    pushList(details.inspections);
    pushList(details.inspection);
  }
  return out;
}

function extractFromStandardInspections(
  extras: RepairPartExtra[],
  inspections: Array<Record<string, unknown>>,
): void {
  for (const insp of inspections) {
    const observedAt =
      str(insp.inspected_at)?.slice(0, 10)
      ?? str(insp.created_at)?.slice(0, 10)
      ?? null;
    const items = Array.isArray(insp.checked_items) ? insp.checked_items : [];
    for (const item of items) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      pushFromCheckedItem(extras, item as Record<string, unknown>, observedAt);
    }
    // Nested blocks with their own checked_items
    const blocks = Array.isArray(insp.inspection_blocks) ? insp.inspection_blocks : [];
    for (const block of blocks) {
      if (!block || typeof block !== "object" || Array.isArray(block)) continue;
      const b = block as Record<string, unknown>;
      const blockItems = Array.isArray(b.checked_items) ? b.checked_items : [];
      for (const item of blockItems) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        pushFromCheckedItem(extras, item as Record<string, unknown>, observedAt);
      }
    }
  }
}

function extractBodyPanelsArray(
  extras: RepairPartExtra[],
  panels: unknown,
  observedAt: string | null,
): void {
  if (!Array.isArray(panels)) return;
  for (const panel of panels) {
    if (!panel || typeof panel !== "object" || Array.isArray(panel)) continue;
    const p = panel as Record<string, unknown>;
    const partRaw =
      str(p.part)
      ?? str(p.panel)
      ?? str(p.label)
      ?? str(p.part_label)
      ?? str(p.name)
      ?? str(p.korean);
    const action =
      str(p.action)
      ?? str(p.work)
      ?? str(p.damage)
      ?? (Array.isArray(p.codes) ? p.codes.map((c) => str(c)).filter(Boolean).join(" ") : null)
      ?? str(p.damage_code);
    if (!partRaw || isOriginalOrCleanAction(action)) continue;
    // Skip pure Encar codes like P022 without a human name when that's all we have
    if (isNumericPartCode(partRaw) && !str(p.panel) && !str(p.label) && !str(p.part_label)) continue;
    pushRepairPartExtra(
      extras,
      repairPartCategoryFromAction([action], action),
      partRaw,
      observedAt,
    );
  }
}

function extractPanelsMap(
  extras: RepairPartExtra[],
  panels: unknown,
  observedAt: string | null,
): void {
  if (!panels || typeof panels !== "object" || Array.isArray(panels)) return;
  for (const [part, actionRaw] of Object.entries(panels as Record<string, unknown>)) {
    const action = str(actionRaw);
    if (!part || isOriginalOrCleanAction(action)) continue;
    if (!BODY_PANEL_NAME_RE.test(part) && !/_/.test(part)) {
      // Still accept known map keys like left_front_fender
      if (!/fender|door|hood|bumper|roof|trunk|quarter|sill|grille|wing|panel/i.test(part)) continue;
    }
    pushRepairPartExtra(
      extras,
      repairPartCategoryFromAction([action], action),
      part,
      observedAt,
    );
  }
}

function extractFromLotInspect(extras: RepairPartExtra[], lots: Array<Record<string, unknown>>): void {
  for (const lot of lots) {
    const details = (lot.details ?? {}) as Record<string, unknown>;
    const inspect = (details.inspect ?? {}) as Record<string, unknown>;
    const inspectOuter = (details.inspect_outer ?? inspect.inspect_outer ?? {}) as Record<string, unknown>;
    const observedAt =
      str(inspectOuter.inspection_date)?.slice(0, 10)
      ?? str(inspect.inspection_date)?.slice(0, 10)
      ?? str(inspect.date)?.slice(0, 10)
      ?? null;

    extractBodyPanelsArray(extras, inspect.body_panels, observedAt);
    extractBodyPanelsArray(extras, inspect.panels, observedAt);
    extractBodyPanelsArray(extras, inspect.outers, observedAt);
    extractBodyPanelsArray(extras, details.panels, observedAt);

    extractPanelsMap(extras, inspectOuter.panels, observedAt);
    if (inspect.panels && typeof inspect.panels === "object" && !Array.isArray(inspect.panels)) {
      extractPanelsMap(extras, inspect.panels, observedAt);
    }

    // Nested korean_history style (rare on local, common on VHR demos)
    const kh = (details.korean_history ?? lot.korean_history ?? {}) as Record<string, unknown>;
    const khInspect = (kh.inspect ?? {}) as Record<string, unknown>;
    extractBodyPanelsArray(extras, khInspect.body_panels, observedAt);
    const khOuter = (kh.inspect_outer ?? {}) as Record<string, unknown>;
    extractPanelsMap(extras, khOuter.panels, observedAt);
  }
}

/**
 * Build kr_parts_* vehicleExtras from local Carstat payload when panel damage exists.
 * Returns undefined when nothing found (UI hides the diagram section).
 */
export function extractLocalRepairPartExtras(
  raw: Record<string, unknown>,
  lots: Array<Record<string, unknown>>,
): RepairPartExtra[] | undefined {
  const extras: RepairPartExtra[] = [];
  extractFromStandardInspections(extras, collectInspections(raw, lots));
  extractFromLotInspect(extras, lots);

  // Root-level inspect (some payloads)
  if (raw.inspect && typeof raw.inspect === "object" && !Array.isArray(raw.inspect)) {
    extractFromLotInspect(extras, [{ details: { inspect: raw.inspect } }]);
  }

  return extras.length > 0 ? extras : undefined;
}
