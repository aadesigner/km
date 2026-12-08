import { cleanDisplayText, sanitizeRegistryDetailRows } from "@/lib/report-display";
import { isDateOnlyRegistryTitle } from "@/lib/registry-history";

export type HistoryDetailRow = { label: string; value: string };

/**
 * Split provider titles like "License plate: 12가3456" or
 * "First registration: 2014" into a clean title + detail row.
 */
export function splitColonTitle(
  title: string | null | undefined,
): { title: string; label: string; value: string } | null {
  const raw = cleanDisplayText(title);
  if (!raw) return null;
  // Avoid URLs / clock-style strings with many colons.
  if (/https?:\/\//i.test(raw)) return null;
  const m = raw.match(/^(.{2,48}?)\s*:\s*(.+)$/);
  if (!m) return null;
  const label = m[1]!.trim();
  const value = m[2]!.trim();
  if (!label || !value) return null;
  if (label.includes(":")) return null;
  return { title: label, label, value };
}

function detailAlreadyHasBody(details: HistoryDetailRow[], body: string): boolean {
  const needle = body.toLowerCase().replace(/\s+/g, " ").trim();
  if (!needle) return false;
  const short = needle.slice(0, Math.min(48, needle.length));
  return details.some((d) => {
    const value = d.value.toLowerCase().replace(/\s+/g, " ").trim();
    if (!value) return false;
    if (value === needle) return true;
    // Long recall/defect text often starts the same even if card subtitle was truncated.
    if (needle.length >= 40 && (value.includes(short) || needle.includes(value.slice(0, 48)))) {
      return true;
    }
    return false;
  });
}

/**
 * Ensure Events / service cards can expand like First registration:
 * reuse provider details when present, otherwise synthesize from
 * colon-titles and secondary fields (date, subtitle, mileage, …).
 *
 * Always keep long subtitle/description text in expand rows — Korean
 * recalls often already have a "Recall date" detail, which used to skip
 * the defect description entirely.
 */
export function ensureExpandableDetails(input: {
  title?: string | null;
  details?: HistoryDetailRow[] | null;
  date?: string | null;
  subtitle?: string | null;
  description?: string | null;
  mileage?: number | null;
  location?: string | null;
  amount?: string | null;
}): { title: string | null; details: HistoryDetailRow[] } {
  let title = cleanDisplayText(input.title);
  let details = sanitizeRegistryDetailRows(input.details);

  const split = splitColonTitle(title);
  if (split) {
    title = split.title;
    if (!details.some((d) => d.label.toLowerCase() === split.label.toLowerCase())) {
      details = [{ label: split.label, value: split.value }, ...details];
    }
  }

  const hasMileageDetail = details.some((d) =>
    /mileage|odometer|주행거리|driving\s*distance/i.test(d.label),
  );
  if (
    input.mileage != null
    && Number.isFinite(input.mileage)
    && input.mileage > 0
    && !hasMileageDetail
  ) {
    details = [
      ...details,
      { label: "Mileage", value: `${Number(input.mileage).toLocaleString()} km` },
    ];
  }

  const bodyRaw = cleanDisplayText(input.subtitle) ?? cleanDisplayText(input.description);
  // Never promote a date-only body into Description (KR recall shells echo the date there).
  const body = bodyRaw && !isDateOnlyRegistryTitle(bodyRaw) ? bodyRaw : null;
  if (
    body
    && body.toLowerCase() !== (title ?? "").toLowerCase()
    && !detailAlreadyHasBody(details, body)
  ) {
    const label = body.length > 80 || /\b(defect|interfere|engine|wiring|recall)\b/i.test(body)
      ? "Description"
      : "Details";
    // Keep date-like rows first, then the full narrative.
    const dateRows = details.filter((d) => /date|일자|일시/i.test(d.label));
    const otherRows = details.filter((d) => !/date|일자|일시/i.test(d.label));
    details = [...dateRows, { label, value: body }, ...otherRows];
  }

  // Scrub any leftover date-only Description rows from provider details.
  details = details.filter((d) => {
    if (!isDateOnlyRegistryTitle(d.value)) return true;
    if (/date|일자|일시|post\s*date/i.test(d.label)) return true;
    return !/description|details|defect|subtitle|summary|note/i.test(d.label);
  });

  if (details.length > 0) return { title, details };

  const rows: HistoryDetailRow[] = [];
  const date = cleanDisplayText(input.date);
  if (date) rows.push({ label: "Date", value: date });

  if (body && body.toLowerCase() !== (title ?? "").toLowerCase()) {
    rows.push({
      label: body.length > 80 ? "Description" : "Details",
      value: body,
    });
  }

  if (input.mileage != null && Number.isFinite(input.mileage) && input.mileage > 0) {
    rows.push({ label: "Mileage", value: `${Number(input.mileage).toLocaleString()} km` });
  }

  const location = cleanDisplayText(input.location);
  if (location) rows.push({ label: "Location", value: location });

  const amount = cleanDisplayText(input.amount);
  if (amount) rows.push({ label: "Amount", value: amount });

  return { title, details: rows };
}
