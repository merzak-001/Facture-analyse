import { Type, type Schema } from "@google/genai";
import { z } from "zod";

export const InvoiceStatusSchema = z.enum([
  "verified",
  "needs_review",
  "duplicate",
  "error",
]);

export type InvoiceStatus = z.infer<typeof InvoiceStatusSchema>;

export const ConfidenceLevelSchema = z.enum(["high", "medium", "low"]);
export type ConfidenceLevel = z.infer<typeof ConfidenceLevelSchema>;

export const NifStatusSchema = z.enum([
  "matched",
  "replaced",
  "not_found",
  "missing",
  "error",
]);
export type NifStatus = z.infer<typeof NifStatusSchema>;

export const InvoiceExtractionSchema = z.object({
  vendor_name: z.string().min(1).default("Unknown Supplier"),
  vendor_nif: z.string().nullable().default(null),
  invoice_number: z.string().nullable().default(null),
  invoice_date: z.string().nullable().default(null),
  currency: z.string().min(1).default("DA"),
  subtotal: z.number().nullable().default(null),
  tax: z.number().nullable().default(null),
  total: z.number().nullable().default(null),
  item_nature: z.string().nullable().default(null),
  short_description: z.string().nullable().default(null),
  confidence: ConfidenceLevelSchema.default("medium"),
  layout_notes: z.string().nullable().default(null),
  extraction_warnings: z.array(z.string()).default([]),
});

export type InvoiceExtraction = z.infer<typeof InvoiceExtractionSchema>;

export interface InvoiceRecord {
  id: number;
  file_name: string;
  file_hash: string;
  file_size: number;
  vendor_name: string;
  vendor_nif: string | null;
  nif_official_name: string | null;
  nif_status: NifStatus;
  ocr_vendor_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  currency: string;
  subtotal: number | null;
  tax: number | null;
  total: number | null;
  item_nature: string | null;
  short_description: string | null;
  status: InvoiceStatus;
  validation_notes: string[];
  confidence: ConfidenceLevel;
  layout_notes: string | null;
  raw_json: string | null;
  created_at: string;
}

export const GEMINI_INVOICE_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  description:
    "Core 6 fields extracted from a scanned invoice (Supplier, Invoice Number, Invoice Date, Montant HT, Montant TTC, and Short French Description).",
  properties: {
    vendor_name: {
      type: Type.STRING,
      description:
        "Supplier / Fournisseur name (without city unless part of the registered name, e.g. 'BELEZREGUE Tarek'). Use 'Unknown Supplier' if illegible.",
    },
    vendor_nif: {
      type: Type.STRING,
      nullable: true,
      description:
        "Supplier / Fournisseur's 15-digit or 20-digit Algerian NIF (Numéro d'Identification Fiscale / MF), digits only. Do NOT extract the client/buyer NIF. Null if absent or illegible.",
    },
    invoice_number: {
      type: Type.STRING,
      nullable: true,
      description:
        "Invoice number (N° Facture), e.g. '00021/2026'. Null if absent.",
    },
    invoice_date: {
      type: Type.STRING,
      nullable: true,
      description:
        "Invoice date normalized to ISO YYYY-MM-DD (e.g. '2026-11-25' for 25/11/2026). Null if illegible.",
    },
    currency: {
      type: Type.STRING,
      description:
        "Currency code, always 'DA' for Algerian Dinars unless another currency is explicitly used.",
    },
    subtotal: {
      type: Type.NUMBER,
      nullable: true,
      description:
        "Montant HT (pre-tax subtotal) as a plain decimal number. Null if not shown on the scan.",
    },
    tax: {
      type: Type.NUMBER,
      nullable: true,
      description:
        "Montant TVA (tax amount) if printed, or null if absent/exempt.",
    },
    total: {
      type: Type.NUMBER,
      nullable: true,
      description:
        "Montant TTC (final gross total payable) as a plain decimal number. Null if illegible.",
    },
    item_nature: {
      type: Type.STRING,
      nullable: true,
      description:
        "Very short summary in French of the nature/category of items bought (e.g. 'fournitures informatiques et matériel de maintenance'). Do NOT list every individual line item.",
    },
    short_description: {
      type: Type.STRING,
      nullable: true,
      description:
        "Short formal French memo sentence matching: \"Nous vous transmettons ci-joint, la facture concernant l'achat [nature courte], auprès du fournisseur [Fournisseur/Ville].\" Keep it concise and natural in French.",
    },
    confidence: {
      type: Type.STRING,
      enum: ["high", "medium", "low"],
      description: "Overall scan legibility: high, medium, or low.",
    },
    layout_notes: {
      type: Type.STRING,
      nullable: true,
      description:
        "Brief scan form note (e.g., 'Scanned French invoice with TVA table').",
    },
    extraction_warnings: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description:
        "Any smudged, missing, or ambiguous values noticed on the scan.",
    },
  },
  required: [
    "vendor_name",
    "currency",
    "short_description",
    "confidence",
    "extraction_warnings",
  ],
};

export interface DuplicateMatch {
  id: number;
  file_name: string;
  reason: string;
}

export function normalizeCurrency(raw: string | null | undefined): string {
  const cleaned = (raw ?? "DA").trim().toUpperCase();
  if (!cleaned || cleaned === "DZD" || cleaned === "DA" || cleaned === "DINAR" || cleaned === "DINARS") {
    return "DA";
  }
  if (/^[A-Z]{2,3}$/.test(cleaned)) return cleaned;
  return "DA";
}

export function normalizeIsoDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  // Handle DD/MM/YYYY or DD-MM-YYYY common on French/Algerian invoices
  const dmy = trimmed.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, "0");
    const month = dmy[2].padStart(2, "0");
    const year = dmy[3];
    return `${year}-${month}-${day}`;
  }
  const parsed = Date.parse(trimmed);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return null;
}

export function formatFrenchDate(isoDate: string | null | undefined): string {
  if (!isoDate) return "—";
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function formatAmountDA(
  value: number | null | undefined,
  currency = "DA"
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }
  const fixed = value.toFixed(2);
  const [intPart, decPart] = fixed.split(".");
  const spaced = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${spaced}.${decPart} ${currency || "DA"}`;
}

export function roundMoney(value: number | null | undefined): number | null {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return null;
  }
  return Math.round(value * 100) / 100;
}

export function buildDefaultFrenchDescription(
  vendorName: string,
  itemNature?: string | null
): string {
  const nature = itemNature?.trim() || "des articles et prestations facturés";
  return `Nous vous transmettons ci-joint, la facture concernant l'achat ${
    /^(de |d'|des |du )/i.test(nature) ? nature : `de ${nature}`
  }, auprès du fournisseur ${vendorName}.`;
}

/**
 * Runs deterministic accounting & scan-quality checks on extracted Montant HT / TTC fields.
 */
export function validateInvoiceData(
  data: Pick<
    InvoiceExtraction,
    | "vendor_name"
    | "invoice_number"
    | "invoice_date"
    | "subtotal"
    | "tax"
    | "total"
    | "short_description"
    | "confidence"
    | "extraction_warnings"
  > & { nif_status?: NifStatus },
  duplicate: DuplicateMatch | null = null
): { status: InvoiceStatus; notes: string[] } {
  const notes: string[] = [...(data.extraction_warnings ?? [])];
  let needsReview = false;

  if (
    !data.vendor_name ||
    data.vendor_name.trim().toLowerCase() === "unknown supplier" ||
    data.vendor_name.trim().toLowerCase() === "unknown vendor"
  ) {
    notes.push("Supplier name (Fournisseur) could not be confidently identified.");
    needsReview = true;
  }

  if (!data.invoice_number) {
    notes.push("Invoice number (N° Facture) is missing or illegible.");
    needsReview = true;
  }

  if (!data.invoice_date) {
    notes.push("Invoice date is missing or illegible.");
    needsReview = true;
  }

  if (data.subtotal === null || data.subtotal === undefined) {
    notes.push("Montant HT is missing or illegible.");
    needsReview = true;
  }

  if (data.total === null || data.total === undefined) {
    notes.push("Montant TTC is missing or illegible.");
    needsReview = true;
  }

  if (
    data.subtotal !== null &&
    data.subtotal !== undefined &&
    data.total !== null &&
    data.total !== undefined
  ) {
    if (data.subtotal > data.total + 0.05) {
      notes.push(
        `Montant HT (${data.subtotal.toFixed(2)} DA) exceeds Montant TTC (${data.total.toFixed(2)} DA).`
      );
      needsReview = true;
    } else if (data.tax !== null && data.tax !== undefined) {
      const expected = Math.round((data.subtotal + data.tax) * 100) / 100;
      const delta = Math.round((data.total - expected) * 100) / 100;
      if (Math.abs(delta) > 0.5) {
        notes.push(
          `Math check: HT (${data.subtotal.toFixed(2)}) + TVA (${data.tax.toFixed(2)}) = ${expected.toFixed(2)}, vs TTC ${data.total.toFixed(2)} (diff ${delta > 0 ? "+" : ""}${delta.toFixed(2)}).`
        );
        needsReview = true;
      }
    }
  }

  if (!data.short_description?.trim()) {
    notes.push("Short French description could not be generated.");
    needsReview = true;
  }

  if (data.confidence === "low") {
    notes.push("Low scan legibility reported by vision extractor.");
    needsReview = true;
  }

  if (data.nif_status === "replaced") {
    needsReview = true;
  }

  if (duplicate) {
    notes.unshift(
      `Possible duplicate of #${duplicate.id} (${duplicate.file_name}): ${duplicate.reason}`
    );
    return { status: "duplicate", notes };
  }

  return {
    status: needsReview ? "needs_review" : "verified",
    notes,
  };
}
