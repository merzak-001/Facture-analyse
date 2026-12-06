import { NextResponse } from "next/server";
import { hasServerApiKey } from "@/lib/gemini";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    hasServerKey: hasServerApiKey(),
  });
}
