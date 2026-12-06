"use client";

import { useRef, useState } from "react";
import type { SqlTraceItem } from "@/lib/analytics";
import {
  Bot,
  ChevronDown,
  ChevronRight,
  Database,
  Loader2,
  Send,
  Sparkles,
  User,
} from "lucide-react";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sqlTraces?: SqlTraceItem[];
  tableResult?: {
    columns: string[];
    rows: Record<string, unknown>[];
  } | null;
  error?: boolean;
}

const STARTER_PROMPTS = [
  "Total Montant HT and Montant TTC in DA?",
  "Rank suppliers by total TTC spend and invoice count.",
  "Show all invoices flagged for review or duplicates.",
  "Summarize what was bought by supplier and month.",
];

export function AnalyticsChat({
  apiKey,
  model,
  invoiceCount,
}: {
  apiKey: string;
  model: string;
  invoiceCount: number;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>(
    {}
  );
  const msgCounterRef = useRef(0);

  function nextMsgId(prefix: string): string {
    msgCounterRef.current += 1;
    return `${prefix}-${msgCounterRef.current}`;
  }

  async function askQuestion(questionText: string) {
    const trimmed = questionText.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = {
      id: nextMsgId("u"),
      role: "user",
      content: trimmed,
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInput("");
    setLoading(true);

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (apiKey.trim()) {
        headers["x-gemini-api-key"] = apiKey.trim();
      }

      const res = await fetch("/api/analytics/chat", {
        method: "POST",
        headers,
        body: JSON.stringify({
          question: trimmed,
          model,
          history: messages.map((m) => ({ role: m.role, content: m.content })),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to run analytics query");
      }

      const assistantMsg: ChatMessage = {
        id: nextMsgId("a"),
        role: "assistant",
        content: data.answer,
        sqlTraces: data.sqlTraces,
        tableResult: data.tableResult,
      };
      setMessages([...nextMessages, assistantMsg]);
    } catch (err) {
      const errMsg: ChatMessage = {
        id: nextMsgId("e"),
        role: "assistant",
        content:
          err instanceof Error ? err.message : "Failed to reach analytics agent",
        error: true,
      };
      setMessages([...nextMessages, errMsg]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col h-full rounded-2xl border border-slate-800 bg-slate-900/80 overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3.5 bg-slate-900">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-400">
            <Bot className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Data Analytics Agent
            </h2>
            <p className="text-[11px] text-slate-400">
              SQL-verified answers across {invoiceCount}{" "}
              {invoiceCount === 1 ? "invoice" : "invoices"}
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
          <Database className="w-3 h-3" />
          SQLite Read-Only
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4 min-h-[380px] max-h-[640px]">
        {messages.length === 0 ? (
          <div className="space-y-4 py-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-xs text-slate-300 leading-relaxed">
              <div className="flex items-center gap-1.5 font-semibold text-indigo-300 mb-1">
                <Sparkles className="w-3.5 h-3.5" />
                Zero-Hallucination Math
              </div>
              Ask anything about vendor spend, taxes, monthly trends, or flagged
              scans. The agent writes and runs real SQLite queries against your
              extracted invoice ledger before answering.
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Try a question
              </p>
              <div className="flex flex-col gap-1.5">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => askQuestion(prompt)}
                    disabled={loading}
                    className="text-left rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2 text-xs text-slate-300 hover:border-indigo-500/40 hover:bg-indigo-500/10 hover:text-slate-100 transition"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const traceOpen = Boolean(expandedTraces[msg.id]);
            return (
              <div
                key={msg.id}
                className={`flex gap-2.5 ${
                  msg.role === "user" ? "justify-end" : "justify-start"
                }`}
              >
                {msg.role === "assistant" && (
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-400">
                    <Bot className="w-3.5 h-3.5" />
                  </div>
                )}

                <div
                  className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    msg.role === "user"
                      ? "bg-indigo-600 text-white"
                      : msg.error
                      ? "border border-rose-500/40 bg-rose-500/10 text-rose-200"
                      : "border border-slate-800 bg-slate-950/70 text-slate-200"
                  }`}
                >
                  <div className="whitespace-pre-wrap">{msg.content}</div>

                  {msg.tableResult && msg.tableResult.rows.length > 0 && (
                    <div className="mt-3 overflow-x-auto rounded-lg border border-slate-800 bg-slate-900">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-slate-800/70 text-slate-300">
                          <tr>
                            {msg.tableResult.columns.map((col) => (
                              <th
                                key={col}
                                className="px-2.5 py-1.5 font-medium whitespace-nowrap"
                              >
                                {col}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {msg.tableResult.rows.slice(0, 12).map((row, rIdx) => (
                            <tr key={rIdx}>
                              {msg.tableResult!.columns.map((col) => (
                                <td
                                  key={col}
                                  className="px-2.5 py-1.5 font-mono text-slate-300 whitespace-nowrap"
                                >
                                  {row[col] === null || row[col] === undefined
                                    ? "—"
                                    : String(row[col])}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {msg.sqlTraces && msg.sqlTraces.length > 0 && (
                    <div className="mt-2.5 pt-2 border-t border-slate-800/80">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedTraces((prev) => ({
                            ...prev,
                            [msg.id]: !prev[msg.id],
                          }))
                        }
                        className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-indigo-300"
                      >
                        {traceOpen ? (
                          <ChevronDown className="w-3 h-3" />
                        ) : (
                          <ChevronRight className="w-3 h-3" />
                        )}
                        {msg.sqlTraces.length} SQL{" "}
                        {msg.sqlTraces.length === 1 ? "query" : "queries"}{" "}
                        executed
                      </button>

                      {traceOpen && (
                        <div className="mt-2 space-y-1.5">
                          {msg.sqlTraces.map((trace, tIdx) => (
                            <div
                              key={tIdx}
                              className="rounded border border-slate-800 bg-slate-900 p-2 font-mono text-[10px] text-cyan-300 overflow-x-auto"
                            >
                              <div>{trace.sql}</div>
                              <div className="mt-1 text-slate-500">
                                {trace.error
                                  ? `Error: ${trace.error}`
                                  : `Returned ${trace.rowCount} row(s)`}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {msg.role === "user" && (
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-slate-300">
                    <User className="w-3.5 h-3.5" />
                  </div>
                )}
              </div>
            );
          })
        )}

        {loading && (
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />
            Querying ledger and computing analytics...
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          askQuestion(input);
        }}
        className="border-t border-slate-800 p-3 bg-slate-900"
      >
        <div className="flex items-center gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about spend, vendors, taxes, anomalies..."
            disabled={loading}
            className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-40 transition"
            aria-label="Send message"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </div>
      </form>
    </div>
  );
}
