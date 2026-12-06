import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runAnalyticsAgent } from "@/lib/analytics";

export const dynamic = "force-dynamic";

const ChatRequestSchema = z.object({
  question: z.string().min(1, "Question cannot be empty"),
  model: z.string().nullable().optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string(),
      })
    )
    .optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = ChatRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid chat request", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const apiKey = request.headers.get("x-gemini-api-key");
    const result = await runAnalyticsAgent({
      question: parsed.data.question,
      history: parsed.data.history,
      model: parsed.data.model,
      apiKey,
    });

    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Analytics agent failed to respond";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
