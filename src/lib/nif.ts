import https from "node:https";
import { buildDefaultFrenchDescription, type NifStatus } from "./schema";

const DGI_NIF_HOST = "nifenligne.mf.gov.dz";
const DGI_NIF_PATH = "/nif.asp";
const DGI_TIMEOUT_MS = 12_000;

// Scoped agent for nifenligne.mf.gov.dz which serves an incomplete CA chain on Windows/Node.
const dgiAgent = new https.Agent({
  rejectUnauthorized: false,
  keepAlive: true,
});

export interface NifMatchRow {
  nif: string;
  name: string;
}

export interface NifLookupResult {
  found: boolean;
  status: "found" | "not_found" | "invalid" | "error";
  nif: string | null;
  officialName: string | null;
  matches: NifMatchRow[];
  message: string;
}

export function normalizeNif(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D+/g, "");
  if (digits.length === 15 || digits.length === 20) {
    return digits;
  }
  return null;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    );
}

function cleanHtmlText(htmlFragment: string): string {
  return decodeHtmlEntities(htmlFragment.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function postNifHtml(nif: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const body = `nif=${encodeURIComponent(nif)}`;
    const req = https.request(
      {
        hostname: DGI_NIF_HOST,
        port: 443,
        path: DGI_NIF_PATH,
        method: "POST",
        agent: dgiAgent,
        timeout: DGI_TIMEOUT_MS,
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "Content-Length": Buffer.byteLength(body),
          "User-Agent": "ScanLedgerAI/1.0",
          Accept: "text/html,application/xhtml+xml",
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const status = res.statusCode ?? 0;
          const html = Buffer.concat(chunks).toString("utf8");
          if (status >= 200 && status < 400) {
            resolve(html);
          } else {
            reject(new Error(`DGI NIF portal returned HTTP ${status}`));
          }
        });
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error("DGI NIF portal timed out after 12s"));
    });
    req.on("error", (err) => reject(err));
    req.write(body);
    req.end();
  });
}

export function parseDgiNifResponseHtml(
  html: string,
  queriedNif: string
): NifLookupResult {
  const errorMatch = html.match(/<div[^>]*class=["']error["'][^>]*>([\s\S]*?)<\/div>/i);
  if (errorMatch) {
    const msg = cleanHtmlText(errorMatch[1]);
    return {
      found: false,
      status: "not_found",
      nif: queriedNif,
      officialName: null,
      matches: [],
      message: msg || "NIF inexistant sur le portail DGI.",
    };
  }

  const tableMatch = html.match(/<table[\s\S]*?<\/table>/i);
  if (!tableMatch) {
    return {
      found: false,
      status: "not_found",
      nif: queriedNif,
      officialName: null,
      matches: [],
      message: "Aucun résultat retourné par nifenligne.mf.gov.dz.",
    };
  }

  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  const tdRegex = /<td[^>]*>([\s\S]*?)<\/td>/gi;
  const matches: NifMatchRow[] = [];

  let rowExec: RegExpExecArray | null;
  while ((rowExec = rowRegex.exec(tableMatch[0])) !== null) {
    const rowHtml = rowExec[1];
    const cells: string[] = [];
    let tdExec: RegExpExecArray | null;
    tdRegex.lastIndex = 0;
    while ((tdExec = tdRegex.exec(rowHtml)) !== null) {
      cells.push(cleanHtmlText(tdExec[1]));
    }
    if (cells.length >= 2 && cells[0] && cells[1]) {
      matches.push({
        nif: cells[0].replace(/\D+/g, "") || cells[0],
        name: cells[1],
      });
    }
  }

  if (matches.length === 0) {
    return {
      found: false,
      status: "not_found",
      nif: queriedNif,
      officialName: null,
      matches: [],
      message: "NIF introuvable dans la table DGI.",
    };
  }

  const exact = matches.find((m) => m.nif === queriedNif) ?? matches[0];
  return {
    found: true,
    status: "found",
    nif: exact.nif,
    officialName: exact.name,
    matches: matches.slice(0, 10),
    message: `NIF trouvé sur DGI: ${exact.name}`,
  };
}

export async function lookupNifOnDgi(
  rawNif: string | null | undefined
): Promise<NifLookupResult> {
  const nif = normalizeNif(rawNif);
  if (!nif) {
    return {
      found: false,
      status: "invalid",
      nif: null,
      officialName: null,
      matches: [],
      message: "NIF must contain 15 or 20 digits.",
    };
  }

  try {
    const html = await postNifHtml(nif);
    return parseDgiNifResponseHtml(html, nif);
  } catch (err) {
    return {
      found: false,
      status: "error",
      nif,
      officialName: null,
      matches: [],
      message:
        err instanceof Error
          ? err.message
          : "Failed to contact nifenligne.mf.gov.dz",
    };
  }
}

const LEGAL_STOP_WORDS = new Set([
  "SARL",
  "EURL",
  "SPA",
  "SNC",
  "ETS",
  "EPE",
  "EPIC",
  "STE",
  "SOCIETE",
  "ENTREPRISE",
  "ETABLISSEMENT",
  "ETABLISSEMENTS",
  "MR",
  "MME",
  "MLLE",
  "M",
  "ET",
  "DE",
  "DU",
  "DES",
  "LA",
  "LE",
  "LES",
  "D",
  "L",
  "ALGERIE",
]);

function normalizeNameText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizeCore(input: string): string[] {
  const norm = normalizeNameText(input);
  if (!norm) return [];
  const allTokens = norm.split(" ").filter(Boolean);
  const filtered = allTokens.filter((t) => !LEGAL_STOP_WORDS.has(t));
  return filtered.length > 0 ? filtered : allTokens;
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost
      );
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function stringSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  return Math.max(0, 1 - levenshteinDistance(a, b) / maxLen);
}

export interface NameComparisonResult {
  isSimilar: boolean;
  score: number;
  reason: string;
}

/**
 * Compares the supplier name extracted from the invoice against the official DGI NIF name.
 * Handles case, accents, punctuation, legal-form prefixes (SARL/SPA/EURL/ETS),
 * word-order swaps (First Last vs Last First), and minor OCR typos.
 */
export function compareSupplierNames(
  invoiceName: string,
  nifName: string
): NameComparisonResult {
  const normInv = normalizeNameText(invoiceName);
  const normNif = normalizeNameText(nifName);

  if (
    !normInv ||
    normInv === "UNKNOWN SUPPLIER" ||
    normInv === "UNKNOWN VENDOR" ||
    !normNif
  ) {
    return {
      isSimilar: false,
      score: 0,
      reason: "Invoice supplier name is missing or unknown.",
    };
  }

  if (normInv === normNif) {
    return { isSimilar: true, score: 1, reason: "Exact normalized match." };
  }

  const invTokens = tokenizeCore(invoiceName);
  const nifTokens = tokenizeCore(nifName);

  const sortedInv = [...invTokens].sort().join(" ");
  const sortedNif = [...nifTokens].sort().join(" ");

  const sortedSim = stringSimilarity(sortedInv, sortedNif);

  // Symmetric best-token fuzzy similarity
  const avgBest = (from: string[], to: string[]) => {
    if (from.length === 0 || to.length === 0) return 0;
    let sum = 0;
    for (const token of from) {
      let best = 0;
      for (const candidate of to) {
        const s = stringSimilarity(token, candidate);
        if (s > best) best = s;
      }
      sum += best;
    }
    return sum / from.length;
  };

  const forward = avgBest(invTokens, nifTokens);
  const backward = avgBest(nifTokens, invTokens);
  const fuzzyTokenSim =
    forward + backward > 0 ? (2 * forward * backward) / (forward + backward) : 0;

  // Substring containment check (e.g. "MAGHREB INFORMATIQUE" inside "SARL MAGHREB INFORMATIQUE SETIF")
  const coreInv = invTokens.join(" ");
  const coreNif = nifTokens.join(" ");
  let containmentSim = 0;
  if (
    coreInv.length >= 4 &&
    coreNif.length >= 4 &&
    (coreInv.includes(coreNif) || coreNif.includes(coreInv))
  ) {
    const ratio =
      Math.min(coreInv.length, coreNif.length) /
      Math.max(coreInv.length, coreNif.length);
    if (ratio >= 0.55) {
      containmentSim = 0.8 + ratio * 0.2;
    }
  }

  const score = Math.round(Math.max(sortedSim, fuzzyTokenSim, containmentSim) * 100) / 100;
  const isSimilar = score >= 0.72;

  return {
    isSimilar,
    score,
    reason: isSimilar
      ? `Names match closely (${Math.round(score * 100)}% similarity).`
      : `Names differ significantly (${Math.round(score * 100)}% similarity).`,
  };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function replaceVendorInDescription(
  description: string | null,
  oldVendor: string,
  newVendor: string,
  itemNature: string | null
): string {
  if (!description?.trim()) {
    return buildDefaultFrenchDescription(newVendor, itemNature);
  }
  const trimmedOld = oldVendor.trim();
  if (
    trimmedOld &&
    trimmedOld.toLowerCase() !== "unknown supplier" &&
    trimmedOld.toLowerCase() !== "unknown vendor"
  ) {
    const re = new RegExp(escapeRegExp(trimmedOld), "gi");
    if (re.test(description)) {
      return description.replace(re, newVendor);
    }
  }
  return description;
}

function formatReplacedVendorName(
  nifOfficialName: string,
  invoiceVendorName: string
): string {
  const cleanNif = nifOfficialName.trim();
  const cleanInvoice = invoiceVendorName.trim();
  const isUnknown =
    !cleanInvoice ||
    cleanInvoice.toLowerCase() === "unknown supplier" ||
    cleanInvoice.toLowerCase() === "unknown vendor";
  if (isUnknown) {
    return cleanNif;
  }
  return `${cleanNif} (${cleanInvoice})`;
}

export interface NifReconciliationResult {
  vendor_name: string;
  vendor_nif: string | null;
  nif_official_name: string | null;
  nif_status: NifStatus;
  short_description: string | null;
  validation_notes: string[];
  similarity_score: number | null;
}

/**
 * Full pipeline:
 * 1. Validate/normalize extracted NIF (15 or 20 digits).
 * 2. Query nifenligne.mf.gov.dz/nif.asp for the official taxpayer name.
 * 3. Compare official name vs invoice name:
 *    - If almost the same -> accept & keep invoice vendor_name (nif_status = 'matched').
 *    - If different -> take the official NIF name and mark it (nif_status = 'replaced').
 */
export async function reconcileVendorWithNif(params: {
  invoiceVendorName: string;
  rawNif: string | null | undefined;
  shortDescription: string | null;
  itemNature: string | null;
}): Promise<NifReconciliationResult> {
  const normalizedNif = normalizeNif(params.rawNif);

  if (!normalizedNif) {
    const rawDigits = params.rawNif?.replace(/\D+/g, "") ?? "";
    const notes =
      rawDigits.length > 0
        ? [
            `Detected NIF "${params.rawNif}" has ${rawDigits.length} digits (DGI requires 15 or 20 digits).`,
          ]
        : [];
    return {
      vendor_name: params.invoiceVendorName,
      vendor_nif: rawDigits || null,
      nif_official_name: null,
      nif_status: "missing",
      short_description: params.shortDescription,
      validation_notes: notes,
      similarity_score: null,
    };
  }

  const lookup = await lookupNifOnDgi(normalizedNif);

  if (lookup.status === "error") {
    return {
      vendor_name: params.invoiceVendorName,
      vendor_nif: normalizedNif,
      nif_official_name: null,
      nif_status: "error",
      short_description: params.shortDescription,
      validation_notes: [
        `Could not verify NIF ${normalizedNif} on DGI portal (${lookup.message}).`,
      ],
      similarity_score: null,
    };
  }

  if (!lookup.found || !lookup.officialName) {
    return {
      vendor_name: params.invoiceVendorName,
      vendor_nif: normalizedNif,
      nif_official_name: null,
      nif_status: "not_found",
      short_description: params.shortDescription,
      validation_notes: [
        `NIF ${normalizedNif} was not found on nifenligne.mf.gov.dz (${lookup.message}).`,
      ],
      similarity_score: null,
    };
  }

  const cmp = compareSupplierNames(params.invoiceVendorName, lookup.officialName);

  if (cmp.isSimilar) {
    return {
      vendor_name: params.invoiceVendorName,
      vendor_nif: normalizedNif,
      nif_official_name: lookup.officialName,
      nif_status: "matched",
      short_description: params.shortDescription,
      validation_notes: [],
      similarity_score: cmp.score,
    };
  }

  // Names are NOT almost the same -> write NIF name followed by (invoice name) and mark it!
  const combinedVendorName = formatReplacedVendorName(
    lookup.officialName,
    params.invoiceVendorName
  );
  const updatedDescription = replaceVendorInDescription(
    params.shortDescription,
    params.invoiceVendorName,
    combinedVendorName,
    params.itemNature
  );

  return {
    vendor_name: combinedVendorName,
    vendor_nif: normalizedNif,
    nif_official_name: lookup.officialName,
    nif_status: "replaced",
    short_description: updatedDescription,
    validation_notes: [
      `NIF name mismatch (${Math.round(cmp.score * 100)}% match): invoice read "${params.invoiceVendorName}", updated to "${combinedVendorName}" (NIF ${normalizedNif}).`,
    ],
    similarity_score: cmp.score,
  };
}
