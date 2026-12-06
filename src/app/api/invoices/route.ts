import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  clearAllInvoices,
  findDuplicateInvoice,
  getDashboardStats,
  insertInvoice,
  listInvoices,
} from "@/lib/db";
import { extractInvoiceFromDocument } from "@/lib/gemini";
import { reconcileVendorWithNif } from "@/lib/nif";
import { validateInvoiceData } from "@/lib/schema";

export const dynamic = "force-dynamic";

const ACCEPTED_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/tiff",
  "image/bmp",
  "image/gif",
  "image/heic",
  "image/heif",
  "image/avif",
]);

function inferMimeType(file: File): string | null {
  const rawType = file.type?.toLowerCase().trim();
  if (rawType === "image/jpg") return "image/jpeg";
  if (rawType && (ACCEPTED_MIME_TYPES.has(rawType) || rawType.startsWith("image/"))) {
    return rawType;
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".tif") || lower.endsWith(".tiff")) return "image/tiff";
  if (lower.endsWith(".bmp")) return "image/bmp";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".heic")) return "image/heic";
  if (lower.endsWith(".heif")) return "image/heif";
  if (lower.endsWith(".avif")) return "image/avif";
  return null;
}

export async function GET(request: NextRequest) {
  try {
    const status = request.nextUrl.searchParams.get("status") ?? "all";
    const search = request.nextUrl.searchParams.get("search") ?? "";
    const invoices = listInvoices({ status, search });
    const stats = getDashboardStats();
    return NextResponse.json({ invoices, stats });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load invoices";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const entries = formData.getAll("files");
    const model = formData.get("model")?.toString() ?? null;
    const apiKey = request.headers.get("x-gemini-api-key");

    const files = entries.filter((item): item is File => item instanceof File);
    if (files.length === 0) {
      return NextResponse.json(
        { error: "No invoice files provided." },
        { status: 400 }
      );
    }

    const processed = [];
    const errors: { fileName: string; error: string }[] = [];

    for (const file of files) {
      const mimeType = inferMimeType(file);
      if (!mimeType) {
        errors.push({
          fileName: file.name,
          error: "Unsupported file type. Upload scanned PDF, JPG, PNG, WebP, or TIFF files.",
        });
        continue;
      }

      try {
        const arrayBuf = await file.arrayBuffer();
        const buffer = Buffer.from(arrayBuf);
        const fileHash = crypto.createHash("sha256").update(buffer).digest("hex");

        const { extracted, rawText } = await extractInvoiceFromDocument({
          buffer,
          mimeType,
          fileName: file.name,
          model,
          apiKey,
        });

        const ocrVendorName = extracted.vendor_name;
        const nifCheck = await reconcileVendorWithNif({
          invoiceVendorName: ocrVendorName,
          rawNif: extracted.vendor_nif,
          shortDescription: extracted.short_description,
          itemNature: extracted.item_nature,
        });

        const finalVendorName = nifCheck.vendor_name;
        const finalShortDescription = nifCheck.short_description;
        const combinedWarnings = [
          ...(extracted.extraction_warnings ?? []),
          ...nifCheck.validation_notes,
        ];

        const duplicate = findDuplicateInvoice(
          fileHash,
          finalVendorName,
          extracted.invoice_number
        );

        const validation = validateInvoiceData(
          {
            ...extracted,
            vendor_name: finalVendorName,
            short_description: finalShortDescription,
            extraction_warnings: combinedWarnings,
            nif_status: nifCheck.nif_status,
          },
          duplicate
        );

        const record = insertInvoice({
          file_name: file.name,
          file_hash: fileHash,
          file_size: buffer.byteLength,
          vendor_name: finalVendorName,
          vendor_nif: nifCheck.vendor_nif,
          nif_official_name: nifCheck.nif_official_name,
          nif_status: nifCheck.nif_status,
          ocr_vendor_name: ocrVendorName,
          invoice_number: extracted.invoice_number,
          invoice_date: extracted.invoice_date,
          due_date: null,
          currency: "DA",
          subtotal: extracted.subtotal,
          tax: extracted.tax,
          total: extracted.total,
          item_nature: extracted.item_nature,
          short_description: finalShortDescription,
          status: validation.status,
          validation_notes: validation.notes,
          confidence: extracted.confidence,
          layout_notes: extracted.layout_notes,
          raw_json: rawText,
        });

        processed.push(record);
      } catch (err) {
        errors.push({
          fileName: file.name,
          error: err instanceof Error ? err.message : "Extraction failed",
        });
      }
    }

    const stats = getDashboardStats();
    const statusCode = processed.length === 0 && errors.length > 0 ? 400 : 200;
    return NextResponse.json({ processed, errors, stats }, { status: statusCode });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to process upload";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE() {
  try {
    clearAllInvoices();
    const stats = getDashboardStats();
    return NextResponse.json({ ok: true, stats });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to clear invoices";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
