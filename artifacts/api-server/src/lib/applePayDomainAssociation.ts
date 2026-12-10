import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

export const APPLE_PAY_DOMAIN_ASSOCIATION =
  "apple-developer-merchantid-domain-association";

/** POK/Apple association payloads are small signed JSON — reject oversized substitutes. */
export const APPLE_PAY_ASSOC_MAX_BYTES = 64 * 1024;

const APPLE_PAY_PSP_ID_RE = /^[A-F0-9]{32,128}$/i;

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
 * Load + validate the Apple Pay domain association file (POK JSON).
 * Fail closed on missing, path escape, oversized, or malformed payloads.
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

  let parsed: unknown;
  try {
    const text = body.toString("utf8").replace(/^\uFEFF/, "");
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reason: "invalid_json", filePath: candidate };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "not_object", filePath: candidate };
  }

  const rec = parsed as Record<string, unknown>;
  const pspId = typeof rec.pspId === "string" ? rec.pspId.trim() : "";
  const signature = typeof rec.signature === "string" ? rec.signature.trim() : "";
  const version = rec.version;
  if (!APPLE_PAY_PSP_ID_RE.test(pspId) || signature.length < 32) {
    return { ok: false, reason: "psp_or_signature", filePath: candidate };
  }
  if (typeof version !== "number" || !Number.isFinite(version)) {
    return { ok: false, reason: "version", filePath: candidate };
  }
  if (/[<>]/.test(pspId) || /[<>]/.test(signature)) {
    return { ok: false, reason: "unsafe_chars", filePath: candidate };
  }

  return { ok: true, body, filePath: candidate };
}
