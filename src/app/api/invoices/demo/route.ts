import { NextResponse } from "next/server";
import { getDashboardStats, seedSampleInvoices } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const inserted = seedSampleInvoices();
    const stats = getDashboardStats();
    return NextResponse.json({ insertedCount: inserted.length, stats });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to seed sample invoices";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
