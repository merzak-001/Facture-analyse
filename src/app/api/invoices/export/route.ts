import { NextResponse } from "next/server";
import { listInvoices } from "@/lib/db";
import { formatFrenchDate } from "@/lib/schema";

export const dynamic = "force-dynamic";

function csvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function GET() {
  const invoices = listInvoices();
  const headers = [
    "Pos.",
    "Fournisseur",
    "NIF",
    "Statut NIF",
    "N° Facture",
    "Date Facture",
    "Montant HT (DA)",
    "Montant TTC (DA)",
    "Nature",
    "Description (Note)",
    "Statut",
    "Fichier",
  ];

  const lines = [
    headers.join(","),
    ...invoices.map((inv, idx) =>
      [
        idx + 1,
        inv.vendor_name,
        inv.vendor_nif,
        inv.nif_status,
        inv.invoice_number,
        formatFrenchDate(inv.invoice_date),
        inv.subtotal,
        inv.total,
        inv.item_nature,
        inv.short_description,
        inv.status,
        inv.file_name,
      ]
        .map(csvCell)
        .join(",")
    ),
  ];

  return new NextResponse(lines.join("\r\n"), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="invoices-export.csv"',
    },
  });
}
