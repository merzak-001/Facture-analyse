import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { deleteInvoice, getDashboardStats, updateInvoice } from "@/lib/db";
import { NifStatusSchema } from "@/lib/schema";

export const dynamic = "force-dynamic";

const PatchInvoiceSchema = z.object({
  vendor_name: z.string().optional(),
  vendor_nif: z.string().nullable().optional(),
  nif_official_name: z.string().nullable().optional(),
  nif_status: NifStatusSchema.optional(),
  invoice_number: z.string().nullable().optional(),
  invoice_date: z.string().nullable().optional(),
  due_date: z.string().nullable().optional(),
  currency: z.string().optional(),
  subtotal: z.number().nullable().optional(),
  tax: z.number().nullable().optional(),
  total: z.number().nullable().optional(),
  item_nature: z.string().nullable().optional(),
  short_description: z.string().nullable().optional(),
  markVerified: z.boolean().optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const numericId = Number(id);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      return NextResponse.json({ error: "Invalid invoice ID" }, { status: 400 });
    }

    const body = await request.json();
    const parsed = PatchInvoiceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid update payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const updated = updateInvoice(numericId, parsed.data);
    if (!updated) {
      return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
    }

    const stats = getDashboardStats();
    return NextResponse.json({ invoice: updated, stats });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update invoice";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const numericId = Number(id);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      return NextResponse.json({ error: "Invalid invoice ID" }, { status: 400 });
    }

    const deleted = deleteInvoice(numericId);
    if (!deleted) {
      return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
    }

    const stats = getDashboardStats();
    return NextResponse.json({ ok: true, stats });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to delete invoice";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
