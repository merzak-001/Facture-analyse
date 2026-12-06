import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { compareSupplierNames, lookupNifOnDgi } from "@/lib/nif";

export const dynamic = "force-dynamic";

const LookupSchema = z.object({
  nif: z.string().min(1),
  invoiceVendorName: z.string().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = LookupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Please provide a valid NIF (15 or 20 digits)." },
        { status: 400 }
      );
    }

    const lookup = await lookupNifOnDgi(parsed.data.nif);
    const comparison =
      lookup.found && lookup.officialName && parsed.data.invoiceVendorName
        ? compareSupplierNames(
            parsed.data.invoiceVendorName,
            lookup.officialName
          )
        : null;

    return NextResponse.json({
      ...lookup,
      comparison,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to look up NIF";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
