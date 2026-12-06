import {
  type Content,
  type FunctionDeclaration,
  GoogleGenAI,
  Type,
} from "@google/genai";
import { executeReadOnlySql } from "./db";
import {
  type AllowedModel,
  resolveApiKey,
  resolveModel,
  withModelFallback,
} from "./gemini";

export interface ChatHistoryMessage {
  role: "user" | "assistant";
  content: string;
}

export interface SqlTraceItem {
  sql: string;
  rowCount: number;
  error?: string;
}

export interface AnalyticsAgentResult {
  answer: string;
  modelUsed: AllowedModel;
  sqlTraces: SqlTraceItem[];
  tableResult: {
    columns: string[];
    rows: Record<string, unknown>[];
  } | null;
}

const RUN_SQL_DECLARATION: FunctionDeclaration = {
  name: "run_sql_query",
  description:
    "Executes a read-only SQLite SELECT or WITH query against the invoices table and returns up to 200 rows. Use this for ALL numbers, counts, sums, averages, groupings, and invoice lookups.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      sql: {
        type: Type.STRING,
        description:
          "A single read-only SQLite SELECT or WITH query against the `invoices` table.",
      },
    },
    required: ["sql"],
  },
};

const ANALYTICS_SYSTEM_PROMPT = `You are a precise Financial & Document Analytics AI Agent.
You answer user questions about scanned invoices stored in a SQLite database.

DATABASE SCHEMA:
Table \`invoices\`:
- id (INTEGER PRIMARY KEY)
- file_name (TEXT)
- file_size (INTEGER)
- vendor_name (TEXT, supplier / fournisseur)
- invoice_number (TEXT, N° Facture, nullable)
- invoice_date (TEXT, ISO 'YYYY-MM-DD', nullable)
- currency (TEXT, 'DA' for Algerian Dinars)
- subtotal (REAL, Montant HT in DA, nullable)
- tax (REAL, TVA in DA, nullable)
- total (REAL, Montant TTC in DA, nullable)
- item_nature (TEXT, short nature of items bought, nullable)
- short_description (TEXT, short French memo sentence, nullable)
- status (TEXT: 'verified' | 'needs_review' | 'duplicate' | 'error')
- validation_notes (TEXT, JSON array of validation warnings)
- confidence (TEXT: 'high' | 'medium' | 'low')
- layout_notes (TEXT, nullable)
- created_at (TEXT, ISO timestamp)

STRICT ANALYTICS RULES:
1. ALWAYS call \`run_sql_query\` before answering any question involving counts, totals, suppliers, dates, duplicates, or statuses. Never calculate sums in your head or guess.
2. Unless the user explicitly asks to include duplicates or inspect all raw uploads, exclude duplicates (\`WHERE status != 'duplicate'\`) when computing Montant HT / Montant TTC totals, and clearly mention if duplicates or \`needs_review\` invoices exist.
3. All monetary figures are in Algerian Dinars (\`DA\`). Format amounts clearly with 2 decimal places (e.g. \`182 700.70 DA\`).
4. Answer in the same language the user asks in (English or French), concisely with exact SQL-verified numbers.`;

export async function runAnalyticsAgent(params: {
  question: string;
  history?: ChatHistoryMessage[];
  model?: string | null;
  apiKey?: string | null;
}): Promise<AnalyticsAgentResult> {
  const apiKey = resolveApiKey(params.apiKey);
  let activeModel = resolveModel(params.model);
  const ai = new GoogleGenAI({ apiKey });

  const contents: Content[] = [];
  for (const msg of (params.history ?? []).slice(-8)) {
    contents.push({
      role: msg.role === "assistant" ? "model" : "user",
      parts: [{ text: msg.content }],
    });
  }
  contents.push({
    role: "user",
    parts: [{ text: params.question }],
  });

  const sqlTraces: SqlTraceItem[] = [];
  let lastTable: AnalyticsAgentResult["tableResult"] = null;

  for (let step = 0; step < 5; step++) {
    const { result: response, modelUsed } = await withModelFallback(
      activeModel,
      (candidateModel) =>
        ai.models.generateContent({
          model: candidateModel,
          contents,
          config: {
            systemInstruction: ANALYTICS_SYSTEM_PROMPT,
            temperature: 0.1,
            tools: [{ functionDeclarations: [RUN_SQL_DECLARATION] }],
          },
        })
    );
    activeModel = modelUsed;

    const candidateContent = response.candidates?.[0]?.content;
    if (candidateContent) {
      contents.push(candidateContent);
    }

    const calls = response.functionCalls ?? [];
    if (calls.length === 0) {
      return {
        answer:
          response.text?.trim() ||
          "I queried the database but did not generate a summary.",
        modelUsed: activeModel,
        sqlTraces,
        tableResult: lastTable,
      };
    }

    const responseParts = calls.map((call) => {
      if (call.name !== "run_sql_query") {
        return {
          functionResponse: {
            id: call.id,
            name: call.name ?? "unknown",
            response: { error: `Unknown tool "${call.name}"` },
          },
        };
      }

      const sqlArg =
        typeof call.args?.sql === "string" ? call.args.sql : "";
      try {
        const result = executeReadOnlySql(sqlArg);
        sqlTraces.push({
          sql: result.sql,
          rowCount: result.rows.length,
        });
        if (result.rows.length > 0) {
          lastTable = {
            columns: result.columns,
            rows: result.rows,
          };
        }
        return {
          functionResponse: {
            id: call.id,
            name: "run_sql_query",
            response: {
              output: {
                columns: result.columns,
                row_count: result.rows.length,
                rows: result.rows,
              },
            },
          },
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        sqlTraces.push({
          sql: sqlArg,
          rowCount: 0,
          error: message,
        });
        return {
          functionResponse: {
            id: call.id,
            name: "run_sql_query",
            response: { error: message },
          },
        };
      }
    });

    contents.push({
      role: "user",
      parts: responseParts,
    });
  }

  return {
    answer:
      "I ran several queries but reached the maximum tool-step limit. Please try narrowing your question.",
    modelUsed: activeModel,
    sqlTraces,
    tableResult: lastTable,
  };
}
