import { GoogleGenAI } from "@google/genai";
import {
  buildDefaultFrenchDescription,
  GEMINI_INVOICE_RESPONSE_SCHEMA,
  type InvoiceExtraction,
  InvoiceExtractionSchema,
  normalizeIsoDate,
  roundMoney,
} from "./schema";

export const ALLOWED_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-4-neon",
] as const;
export type AllowedModel = (typeof ALLOWED_MODELS)[number];

export function resolveModel(model?: string | null): AllowedModel {
  if (model && (ALLOWED_MODELS as readonly string[]).includes(model)) {
    return model as AllowedModel;
  }
  return "gemini-3.5-flash-lite";
}

export function resolveApiKey(headerOrBodyKey?: string | null): string {
  const candidate = headerOrBodyKey?.trim() || process.env.GEMINI_API_KEY?.trim();
  if (!candidate) {
    throw new Error(
      "Missing Gemini API key. Add GEMINI_API_KEY to .env.local or enter your key in Settings."
    );
  }
  return candidate;
}

export function hasServerApiKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

function isRetryableOrFallbackError(err: unknown): {
  retrySame: boolean;
  tryNextModel: boolean;
} {
  const msg = err instanceof Error ? err.message : String(err);
  if (
    msg.includes("503") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("high demand") ||
    msg.includes("429") ||
    msg.includes("RESOURCE_EXHAUSTED")
  ) {
    return { retrySame: true, tryNextModel: true };
  }
  if (msg.includes("404") || msg.includes("NOT_FOUND") || msg.includes("no longer available")) {
    return { retrySame: false, tryNextModel: true };
  }
  return { retrySame: false, tryNextModel: false };
}

export async function withModelFallback<T>(
  primaryModel: AllowedModel,
  fn: (model: AllowedModel) => Promise<T>
): Promise<{ result: T; modelUsed: AllowedModel }> {
  const candidates: AllowedModel[] = [
    primaryModel,
    ...ALLOWED_MODELS.filter((m) => m !== primaryModel),
  ];

  let lastError: unknown;
  for (const candidate of candidates) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const result = await fn(candidate);
        return { result, modelUsed: candidate };
      } catch (err) {
        lastError = err;
        const { retrySame, tryNextModel } = isRetryableOrFallbackError(err);
        if (!retrySame && !tryNextModel) {
          throw err;
        }
        if (retrySame && attempt === 1) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        if (tryNextModel) {
          break;
        }
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("All Gemini models are currently unavailable.");
}

const EXTRACTION_SYSTEM_PROMPT = `You are a financial document processing engine specialized in reading SCANNED invoices (especially Algerian/French commercial invoices in DA / DZD across varying templates and scan qualities).

Extract ONLY the requested core fields into the JSON schema:
1. vendor_name (Fournisseur): Supplier's name as it should appear in a payment table (e.g. "BELEZREGUE Tarek", "SARL Maghreb Info").
2. vendor_nif (NIF du Fournisseur): The SUPPLIER's Algerian Tax ID (NIF / MF / N° Identification Fiscale — 15 or 20 digits, usually printed in the supplier's header/footer alongside RC, NIS, AI). Strip spaces/hyphens so only digits remain. IMPORTANT: Extract ONLY the supplier/fournisseur's NIF, NEVER the client/buyer's NIF. Return null if absent or illegible.
3. invoice_number (N° Facture): Exact invoice number (e.g. "00021/2026").
3. invoice_date (Date Facture): Normalize strictly to ISO YYYY-MM-DD (convert DD/MM/YYYY like 25/11/2026 -> 2026-11-25).
4. currency: Always use "DA" for Algerian Dinars (DA / DZD).
5. subtotal (Montant HT): Pre-tax total as a plain decimal number (convert spaces/commas like "153 530,00" -> 153530.00).
6. tax (TVA): Tax amount if printed, otherwise null (do not invent it).
7. total (Montant TTC): Final gross total payable as a plain decimal number (convert "182 700,70" -> 182700.70). If multi-page, always take the final summary total on the last page.
8. item_nature: Analyze all items/lines bought on the invoice and summarize the OVERALL NATURE in one very short French phrase (e.g. "fournitures pour service informatique et maintenance", "matériel de bureau", "prestations d'étalonnage"). Do NOT list every single item or quantity.
9. short_description: Write one short, formal French memo sentence matching this exact style:
   "Nous vous transmettons ci-joint, la facture concernant l'achat [nature courte des articles], auprès du fournisseur [Fournisseur/Ville si visible]."
   Keep it concise and ready to paste into a "NOTE POUR : LE CONTRÔLEUR FINANCIER" letter.
10. Never fabricate numbers to force HT + TVA = TTC. If a number is smudged or blurry, report what you see and note it in extraction_warnings with confidence "medium" or "low".`;

export async function extractInvoiceFromDocument(params: {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  model?: string | null;
  apiKey?: string | null;
}): Promise<{
  extracted: InvoiceExtraction;
  rawText: string;
  modelUsed: AllowedModel;
}> {
  const apiKey = resolveApiKey(params.apiKey);
  const primaryModel = resolveModel(params.model);
  const ai = new GoogleGenAI({ apiKey });

  if (params.buffer.byteLength > 14 * 1024 * 1024) {
    throw new Error(
      `File "${params.fileName}" is ${(params.buffer.byteLength / (1024 * 1024)).toFixed(1)} MB, which exceeds the 14 MB inline scan limit.`
    );
  }

  const base64Data = params.buffer.toString("base64");

  const { result: response, modelUsed } = await withModelFallback(
    primaryModel,
    (activeModel) =>
      ai.models.generateContent({
        model: activeModel,
        contents: [
          {
            inlineData: {
              mimeType: params.mimeType,
              data: base64Data,
            },
          },
          {
            text: `Extract the supplier name, supplier NIF (15 or 20 digits), invoice number, invoice date, Montant HT, Montant TTC, item nature, and short French description from this scanned invoice ("${params.fileName}").`,
          },
        ],
        config: {
          systemInstruction: EXTRACTION_SYSTEM_PROMPT,
          temperature: 0.1,
          responseMimeType: "application/json",
          responseSchema: GEMINI_INVOICE_RESPONSE_SCHEMA,
        },
      })
  );

  const rawText = response.text?.trim();
  if (!rawText) {
    throw new Error(`Gemini returned an empty response for "${params.fileName}".`);
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new Error(`Failed to parse Gemini JSON output for "${params.fileName}".`);
  }

  const parsed = InvoiceExtractionSchema.parse(parsedJson);
  const vendorName = parsed.vendor_name.trim() || "Unknown Supplier";
  const itemNature = parsed.item_nature?.trim() || null;
  const shortDescription =
    parsed.short_description?.trim() ||
    buildDefaultFrenchDescription(vendorName, itemNature);

  const normalized: InvoiceExtraction = {
    vendor_name: vendorName,
    vendor_nif: parsed.vendor_nif?.replace(/\D+/g, "") || null,
    invoice_number: parsed.invoice_number?.trim() || null,
    invoice_date: normalizeIsoDate(parsed.invoice_date),
    currency: "DA",
    subtotal: roundMoney(parsed.subtotal),
    tax: roundMoney(parsed.tax),
    total: roundMoney(parsed.total),
    item_nature: itemNature,
    short_description: shortDescription,
    confidence: parsed.confidence,
    layout_notes: parsed.layout_notes?.trim() || null,
    extraction_warnings: parsed.extraction_warnings ?? [],
  };

  return {
    extracted: normalized,
    rawText,
    modelUsed,
  };
}
