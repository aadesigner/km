import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

export const APPLE_PAY_DOMAIN_ASSOCIATION =
  "apple-developer-merchantid-domain-association";

/** POK/Apple association payloads are small — reject oversized substitutes. */
export const APPLE_PAY_ASSOC_MAX_BYTES = 64 * 1024;

const APPLE_PAY_PSP_ID_RE = /^[A-F0-9]{32,128}$/i;
const HEX_ONLY_RE = /^[0-9a-fA-F]+$/;

function isPathInsideDir(filePath: string, dirPath: string): boolean {
  let root: string;
  let resolved: string;
  try {
    root = realpathSync(dirPath);
    resolved = realpathSync(filePath);
  } catch {
    return false;
  }
  const rel = path.relative(root, resolved);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export type ApplePayAssociationLoadResult =
  | { ok: true; body: Buffer; filePath: string }
  | { ok: false; reason: string; filePath?: string };

/**
 * Decode association text for shape checks only.
 * POK may ship either raw JSON or the same JSON as a hex string — original bytes are always served.
 */
function associationJsonText(rawUtf8: string): string | null {
  const text = rawUtf8.replace(/^\uFEFF/, "").trim();
  if (!text) return null;
  // Block HTML / script uploads that would be served under .well-known.
  if (text.startsWith("<") || /<script/i.test(text)) return null;

  if (HEX_ONLY_RE.test(text) && text.length % 2 === 0) {
    try {
      const decoded = Buffer.from(text, "hex").toString("utf8").trim();
      if (!decoded.startsWith("{")) return null;
      return decoded;
    } catch {
      return null;
    }
  }

  if (text.startsWith("{")) return text;
  return null;
}

function associationPayloadLooksValid(jsonText: string): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return false;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;

  const rec = parsed as Record<string, unknown>;
  const pspId = typeof rec.pspId === "string" ? rec.pspId.trim() : "";
  const signature = typeof rec.signature === "string" ? rec.signature.trim() : "";
  const version = rec.version;
  if (!APPLE_PAY_PSP_ID_RE.test(pspId) || signature.length < 32) return false;
  if (typeof version !== "number" || !Number.isFinite(version)) return false;
  if (/[<>]/.test(pspId) || /[<>]/.test(signature)) return false;
  return true;
}

/**
 * Load the Apple Pay domain association file.
 * Accepts POK hex or JSON; always returns the file bytes unchanged.
 * Fail closed on missing, path escape, oversized, HTML, or invalid payload shape.
 */
export function loadApplePayDomainAssociationBody(
  publicDir: string,
): ApplePayAssociationLoadResult {
  const candidate = path.join(
    publicDir,
    ".well-known",
    APPLE_PAY_DOMAIN_ASSOCIATION,
  );
  if (!existsSync(candidate) || !statSync(candidate).isFile()) {
    return { ok: false, reason: "missing", filePath: candidate };
  }
  if (!isPathInsideDir(candidate, publicDir)) {
    return { ok: false, reason: "path_escape", filePath: candidate };
  }

  const st = statSync(candidate);
  if (st.size <= 0 || st.size > APPLE_PAY_ASSOC_MAX_BYTES) {
    return { ok: false, reason: "size", filePath: candidate };
  }

  const body = readFileSync(candidate);
  if (body.byteLength !== st.size || body.byteLength > APPLE_PAY_ASSOC_MAX_BYTES) {
    return { ok: false, reason: "read_mismatch", filePath: candidate };
  }

  const jsonText = associationJsonText(body.toString("utf8"));
  if (!jsonText) {
    return { ok: false, reason: "invalid_payload", filePath: candidate };
  }
  if (!associationPayloadLooksValid(jsonText)) {
    return { ok: false, reason: "psp_or_signature", filePath: candidate };
  }

  // Serve exact on-disk bytes (hex or JSON) — never rewrite for Apple/POK verify.
  return { ok: true, body, filePath: candidate };
}
