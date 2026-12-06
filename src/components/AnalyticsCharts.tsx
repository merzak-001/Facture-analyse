"use client";

import type { DashboardStats } from "@/lib/db";
import { formatAmountDA } from "@/lib/schema";
import { BarChart3, Calendar } from "lucide-react";

export function AnalyticsCharts({ stats }: { stats: DashboardStats }) {
  const maxVendorSpend = Math.max(
    1,
    ...stats.spendByVendor.map((v) => v.total_spend)
  );
  const maxMonthSpend = Math.max(
    1,
    ...stats.spendByMonth.map((m) => m.total_spend)
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
            <BarChart3 className="w-4 h-4 text-indigo-400" />
            Total TTC by Supplier (DA)
          </div>
          <span className="text-xs text-slate-400">
            Top {stats.spendByVendor.length}
          </span>
        </div>

        {stats.spendByVendor.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">
            Upload scanned invoices or load demo data to visualize supplier totals.
          </p>
        ) : (
          <div className="space-y-2.5">
            {stats.spendByVendor.map((item) => {
              const pct = Math.max(
                4,
                Math.round((item.total_spend / maxVendorSpend) * 100)
              );
              return (
                <div
                  key={`${item.vendor_name}-${item.currency}`}
                  className="space-y-1"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-200 font-medium truncate pr-2">
                      {item.vendor_name}{" "}
                      <span className="text-slate-500 font-normal">
                        ({item.invoice_count})
                      </span>
                    </span>
                    <span className="font-mono text-slate-200 shrink-0">
                      {formatAmountDA(item.total_spend, "DA")}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-cyan-400 transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
            <Calendar className="w-4 h-4 text-emerald-400" />
            Monthly Spend Trend (TTC / DA)
          </div>
          <span className="text-xs text-slate-400">By invoice date</span>
        </div>

        {stats.spendByMonth.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">
            No monthly data yet.
          </p>
        ) : (
          <div className="space-y-2.5">
            {stats.spendByMonth.map((item) => {
              const pct = Math.max(
                4,
                Math.round((item.total_spend / maxMonthSpend) * 100)
              );
              return (
                <div
                  key={`${item.month}-${item.currency}`}
                  className="space-y-1"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono text-slate-300">
                      {item.month}{" "}
                      <span className="font-sans text-slate-500">
                        ({item.invoice_count}{" "}
                        {item.invoice_count === 1 ? "facture" : "factures"})
                      </span>
                    </span>
                    <span className="font-mono text-slate-200">
                      {formatAmountDA(item.total_spend, "DA")}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
