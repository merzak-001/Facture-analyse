"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DashboardStats } from "@/lib/db";
import {
  formatAmountDA,
  formatFrenchDate,
  type InvoiceRecord,
  type InvoiceStatus,
  type NifStatus,
} from "@/lib/schema";
import { AnalyticsCharts } from "./AnalyticsCharts";
import { AnalyticsChat } from "./AnalyticsChat";
import { InvoiceReviewModal } from "./InvoiceReviewModal";
import { ReglementFactureModal } from "./ReglementFactureModal";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  CopyCheck,
  DatabaseZap,
  Download,
  FileText,
  KeyRound,
  Loader2,
  Printer,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";

const STATUS_BADGES: Record<
  InvoiceStatus,
  { label: string; className: string }
> = {
  verified: {
    label: "Verified",
    className:
      "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  },
  needs_review: {
    label: "Needs Review",
    className:
      "border-amber-500/30 bg-amber-500/10 text-amber-300",
  },
  duplicate: {
    label: "Duplicate",
    className:
      "border-purple-500/30 bg-purple-500/10 text-purple-300",
  },
  error: {
    label: "Error",
    className:
      "border-rose-500/30 bg-rose-500/10 text-rose-300",
  },
};

const NIF_BADGES: Partial<
  Record<NifStatus, { label: string; className: string }>
> = {
  matched: {
    label: "NIF Verified",
    className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  },
  replaced: {
    label: "NIF Name Used",
    className: "border-cyan-400/40 bg-cyan-500/15 text-cyan-200",
  },
  not_found: {
    label: "NIF Not Found",
    className: "border-rose-500/30 bg-rose-500/10 text-rose-300",
  },
  error: {
    label: "NIF Offline",
    className: "border-slate-600/40 bg-slate-800 text-slate-400",
  },
};

export function InvoiceWorkspace({
  initialInvoices,
  initialStats,
  initialHasServerKey,
}: {
  initialInvoices: InvoiceRecord[];
  initialStats: DashboardStats;
  initialHasServerKey: boolean;
}) {
  const [invoices, setInvoices] = useState<InvoiceRecord[]>(initialInvoices);
  const [stats, setStats] = useState<DashboardStats>(initialStats);
  const [hasServerKey, setHasServerKey] = useState(initialHasServerKey);
  const [apiKey, setApiKey] = useState("");
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [keyDraft, setKeyDraft] = useState("");
  const [model, setModel] = useState<
    | "gemini-3.5-flash-lite"
    | "gemini-3.8-flash"
    | "gemini-3.6-flash"
    | "gemini-4-neon"
  >("gemini-3.5-flash-lite");

  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedInvoice, setSelectedInvoice] = useState<InvoiceRecord | null>(
    null
  );
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [reglementInvoices, setReglementInvoices] = useState<
    InvoiceRecord[] | null
  >(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [banner, setBanner] = useState<{
    type: "success" | "error" | "info";
    text: string;
  } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((d) => {
        if (typeof d.hasServerKey === "boolean") {
          setHasServerKey(d.hasServerKey);
        }
        const saved =
          window.localStorage.getItem("scanledger_gemini_key") ?? "";
        if (saved) {
          setApiKey(saved);
          setKeyDraft(saved);
        }
      })
      .catch(() => {});
  }, []);

  const refreshInvoices = useCallback(
    async (nextStatus = statusFilter, nextSearch = searchQuery) => {
      const qs = new URLSearchParams();
      if (nextStatus !== "all") qs.set("status", nextStatus);
      if (nextSearch.trim()) qs.set("search", nextSearch.trim());
      const res = await fetch(`/api/invoices?${qs.toString()}`);
      const data = await res.json();
      if (res.ok) {
        setInvoices(data.invoices);
        setStats(data.stats);
      }
    },
    [statusFilter, searchQuery]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      refreshInvoices(statusFilter, searchQuery);
    }, 180);
    return () => clearTimeout(timer);
  }, [statusFilter, searchQuery, refreshInvoices]);

  async function handleUploadFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    if (!hasServerKey && !apiKey.trim()) {
      setShowKeyModal(true);
      setBanner({
        type: "error",
        text: "Please enter your Gemini API key first (or set GEMINI_API_KEY in .env.local).",
      });
      return;
    }

    setUploading(true);
    setBanner({
      type: "info",
      text: `Scanning ${files.length} ${
        files.length === 1 ? "invoice" : "invoices"
      } with ${model}...`,
    });

    try {
      const formData = new FormData();
      for (const file of files) {
        formData.append("files", file);
      }
      formData.append("model", model);

      const headers: Record<string, string> = {};
      if (apiKey.trim()) {
        headers["x-gemini-api-key"] = apiKey.trim();
      }

      const res = await fetch("/api/invoices", {
        method: "POST",
        headers,
        body: formData,
      });
      const data = await res.json();

      if (!res.ok && (!data.processed || data.processed.length === 0)) {
        const firstErr =
          data.errors?.[0]?.error || data.error || "Extraction failed";
        throw new Error(firstErr);
      }

      const okCount = data.processed?.length ?? 0;
      const errCount = data.errors?.length ?? 0;
      const reviewCount =
        data.processed?.filter(
          (p: InvoiceRecord) => p.status !== "verified"
        ).length ?? 0;

      setBanner({
        type: errCount > 0 ? "info" : "success",
        text: `Processed ${okCount} ${
          okCount === 1 ? "invoice" : "invoices"
        } (${reviewCount} flagged for review/duplicate${
          errCount > 0 ? `, ${errCount} failed: ${data.errors[0].error}` : ""
        }).`,
      });
      await refreshInvoices();
    } catch (err) {
      setBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Upload failed",
      });
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  async function handleSeedDemo() {
    setBanner(null);
    const res = await fetch("/api/invoices/demo", { method: "POST" });
    const data = await res.json();
    if (res.ok) {
      setBanner({
        type: "success",
        text: `Loaded ${data.insertedCount} sample DA invoices (with short French note descriptions, 1 blurry scan, and 1 duplicate).`,
      });
      await refreshInvoices();
    } else {
      setBanner({
        type: "error",
        text: data.error || "Failed to load demo invoices",
      });
    }
  }

  async function handleClearAll() {
    const res = await fetch("/api/invoices", { method: "DELETE" });
    if (res.ok) {
      setConfirmClear(false);
      setBanner({
        type: "info",
        text: "Cleared all invoices from local ledger.",
      });
      await refreshInvoices();
    }
  }

  async function copyRowDescription(
    e: React.MouseEvent,
    inv: InvoiceRecord
  ) {
    e.stopPropagation();
    if (!inv.short_description) return;
    await navigator.clipboard.writeText(inv.short_description);
    setCopiedId(inv.id);
    setTimeout(() => setCopiedId((prev) => (prev === inv.id ? null : prev)), 1600);
  }

  function toggleSelectId(e: React.MouseEvent, id: number) {
    e.stopPropagation();
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function openReglementForSelected() {
    const chosen = invoices.filter((inv) => selectedIds.includes(inv.id));
    if (chosen.length > 0) {
      setReglementInvoices(chosen);
    }
  }

  function saveApiKey() {
    const trimmed = keyDraft.trim();
    setApiKey(trimmed);
    if (trimmed) {
      window.localStorage.setItem("scanledger_gemini_key", trimmed);
    } else {
      window.localStorage.removeItem("scanledger_gemini_key");
    }
    setShowKeyModal(false);
    setBanner({
      type: "success",
      text: trimmed
        ? "Gemini API key saved in browser storage."
        : "Browser API key cleared.",
    });
  }

  const keyReady = hasServerKey || Boolean(apiKey.trim());

  return (
    <div
      className="min-h-screen flex flex-col"
      onPaste={(e) => {
        const items = Array.from(e.clipboardData?.items ?? []);
        const imageFiles = items
          .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
          .map((item) => item.getAsFile())
          .filter((f): f is File => f !== null);
        if (imageFiles.length > 0 && !uploading) {
          e.preventDefault();
          handleUploadFiles(imageFiles);
        }
      }}
    >
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur-md">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 text-white shadow-lg shadow-indigo-500/20">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-100">
                ScanLedger AI
              </h1>
              <p className="text-xs text-slate-400">
                Factures Scannées (DA) • Extraction & Note Description Agent
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={model}
              onChange={(e) =>
                setModel(
                  e.target.value as
                    | "gemini-3.5-flash-lite"
                    | "gemini-3.8-flash"
                    | "gemini-3.6-flash"
                    | "gemini-4-neon"
                )
              }
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
              aria-label="Select Gemini model"
            >
              <option value="gemini-3.5-flash-lite">
                gemini-3.5-flash-lite (Fast + Auto-Fallback)
              </option>
              <option value="gemini-3.8-flash">
                gemini-3.8-flash (Balanced)
              </option>
              <option value="gemini-3.6-flash">
                gemini-3.6-flash (Fallback)
              </option>
              <option value="gemini-4-neon">
                gemini-4-neon (Hard/Noisy Scans)
              </option>
            </select>

            <button
              type="button"
              onClick={() => setShowKeyModal(true)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                keyReady
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                  : "border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              {keyReady ? "API Key Ready" : "Set Gemini Key"}
            </button>

            <button
              type="button"
              onClick={handleSeedDemo}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition"
            >
              <DatabaseZap className="w-3.5 h-3.5 text-cyan-400" />
              Load Demo Data
            </button>

            <a
              href="/api/invoices/export"
              download="invoices-export.csv"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </a>

            {stats.totalCount > 0 &&
              (confirmClear ? (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-xs">
                  <span className="text-rose-200">Clear all?</span>
                  <button
                    type="button"
                    onClick={handleClearAll}
                    className="rounded bg-rose-600 px-2 py-0.5 text-white hover:bg-rose-500"
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="rounded bg-slate-800 px-2 py-0.5 text-slate-300 hover:bg-slate-700"
                  >
                    No
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-400 hover:text-rose-300 hover:border-rose-500/30 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear
                </button>
              ))}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 sm:px-6 py-5 space-y-5">
        {banner && (
          <div
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs ${
              banner.type === "error"
                ? "border-rose-500/40 bg-rose-500/10 text-rose-200"
                : banner.type === "success"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                : "border-indigo-500/30 bg-indigo-500/10 text-indigo-200"
            }`}
          >
            <span>{banner.text}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-current opacity-70 hover:opacity-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* KPI Cards */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="text-xs text-slate-400">Factures Scannées</div>
            <div className="mt-1 text-2xl font-bold text-slate-100">
              {stats.totalCount}
            </div>
            <div className="mt-1 text-[11px] text-emerald-400">
              {stats.verifiedCount} verified automatically
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="text-xs text-slate-400">
              Total TTC (Excl. Duplicates)
            </div>
            <div className="mt-1 text-xl font-bold font-mono text-slate-100">
              {formatAmountDA(stats.totalTTC, "DA")}
            </div>
            <div className="mt-1 text-[11px] font-mono text-slate-400">
              HT: {formatAmountDA(stats.totalHT, "DA")}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Needs Review</span>
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
            </div>
            <div className="mt-1 text-2xl font-bold text-amber-300">
              {stats.needsReviewCount}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              Missing fields or blurry scan
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Duplicates Caught</span>
              <CopyCheck className="w-3.5 h-3.5 text-purple-400" />
            </div>
            <div className="mt-1 text-2xl font-bold text-purple-300">
              {stats.duplicateCount}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              Matched by file hash or N° Facture
            </div>
          </div>
        </section>

        {/* Split Layout: Left Pipeline & Ledger, Right Analytics Chat */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <div className="xl:col-span-8 space-y-5">
            {/* Scanned Document Dropzone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                if (e.dataTransfer.files?.length) {
                  handleUploadFiles(e.dataTransfer.files);
                }
              }}
              onClick={() => !uploading && fileInputRef.current?.click()}
              className={`cursor-pointer rounded-2xl border-2 border-dashed p-6 text-center transition ${
                dragActive
                  ? "border-indigo-400 bg-indigo-500/10"
                  : "border-slate-800 bg-slate-900/50 hover:border-slate-700 hover:bg-slate-900/80"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/*,.pdf,.jpg,.jpeg,.png,.webp,.tif,.tiff,.bmp,.gif,.heic,.heif,.avif,application/pdf"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    handleUploadFiles(e.target.files);
                  }
                }}
              />

              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 mb-3">
                {uploading ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <UploadCloud className="w-5 h-5" />
                )}
              </div>

              <p className="text-sm font-semibold text-slate-100">
                {uploading
                  ? "Extracting Fournisseur, HT, TTC & French Note Description..."
                  : "Drop scanned images or PDF invoices here (or press Ctrl+V to paste)"}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Supports every image format (JPG, PNG, HEIC, TIFF, BMP, WebP,
                GIF, AVIF) & PDFs — collects Fournisseur, NIF (auto-verified on
                DGI), N° Facture, Date, Montant HT (DA), Montant TTC (DA), and
                Short French Description.
              </p>
            </div>

            {/* Invoices Table */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      ["all", "All"],
                      ["verified", "Verified"],
                      ["needs_review", "Needs Review"],
                      ["duplicate", "Duplicates"],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setStatusFilter(val)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                        statusFilter === val
                          ? "bg-indigo-600 text-white"
                          : "text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {selectedIds.length > 0 && (
                    <button
                      type="button"
                      onClick={openReglementForSelected}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition shadow-sm"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Règlement de Facture ({selectedIds.length})
                    </button>
                  )}
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search fournisseur, NIF, N° facture..."
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {invoices.length === 0 ? (
                <div className="py-12 px-4 text-center space-y-2">
                  <Sparkles className="w-6 h-6 text-slate-600 mx-auto" />
                  <p className="text-sm font-medium text-slate-300">
                    No invoices match this view yet
                  </p>
                  <p className="text-xs text-slate-500">
                    Drop scanned PDFs above or click{" "}
                    <span className="text-cyan-400 font-medium">
                      Load Demo Data
                    </span>{" "}
                    to preview the DA invoice table & generated French notes.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
                      <tr>
                        <th className="pl-3 pr-1 py-2.5 w-8">
                          <input
                            type="checkbox"
                            aria-label="Select all invoices"
                            checked={
                              invoices.length > 0 &&
                              invoices.every((i) => selectedIds.includes(i.id))
                            }
                            onChange={(e) =>
                              setSelectedIds(
                                e.target.checked
                                  ? invoices.map((i) => i.id)
                                  : []
                              )
                            }
                            className="rounded border-slate-600 bg-slate-900 accent-emerald-500"
                          />
                        </th>
                        <th className="px-3 py-2.5 font-medium">Fournisseur</th>
                        <th className="px-3 py-2.5 font-medium">N° Facture</th>
                        <th className="px-3 py-2.5 font-medium">Date</th>
                        <th className="px-3 py-2.5 font-medium text-right">
                          Montant HT
                        </th>
                        <th className="px-3 py-2.5 font-medium text-right">
                          Montant TTC
                        </th>
                        <th className="px-3 py-2.5 font-medium">
                          Description (Note)
                        </th>
                        <th className="px-4 py-2.5 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {invoices.map((inv) => {
                        const badge =
                          STATUS_BADGES[inv.status] ??
                          STATUS_BADGES.needs_review;
                        return (
                          <tr
                            key={inv.id}
                            onClick={() => setSelectedInvoice(inv)}
                            className="cursor-pointer hover:bg-slate-800/40 transition align-top"
                          >
                            <td
                              className="pl-3 pr-1 py-3"
                              onClick={(e) => toggleSelectId(e, inv.id)}
                            >
                              <input
                                type="checkbox"
                                checked={selectedIds.includes(inv.id)}
                                onChange={() => {}}
                                aria-label={`Select invoice ${inv.id}`}
                                className="rounded border-slate-600 bg-slate-900 accent-emerald-500"
                              />
                            </td>
                            <td className="px-3 py-3">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-medium text-slate-100">
                                  {inv.vendor_name}
                                </span>
                                {NIF_BADGES[inv.nif_status] && (
                                  <span
                                    title={
                                      inv.nif_status === "replaced"
                                        ? `Invoice read "${inv.ocr_vendor_name ?? "?"}" — replaced with official DGI NIF name "${inv.nif_official_name ?? inv.vendor_name}"`
                                        : inv.nif_official_name
                                        ? `DGI NIF name: ${inv.nif_official_name}`
                                        : undefined
                                    }
                                    className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${
                                      NIF_BADGES[inv.nif_status]!.className
                                    }`}
                                  >
                                    {NIF_BADGES[inv.nif_status]!.label}
                                  </span>
                                )}
                              </div>
                              {inv.nif_status === "replaced" &&
                                inv.ocr_vendor_name && (
                                  <div className="text-[10px] text-cyan-300/80 truncate max-w-[200px]">
                                    Invoice OCR: {inv.ocr_vendor_name}
                                  </div>
                                )}
                              {inv.vendor_nif && (
                                <div className="text-[10px] font-mono text-slate-400">
                                  NIF: {inv.vendor_nif}
                                </div>
                              )}
                              <div className="text-[11px] text-slate-500 truncate max-w-[160px]">
                                {inv.file_name}
                              </div>
                            </td>
                            <td className="px-3 py-3 font-mono text-slate-300 whitespace-nowrap">
                              {inv.invoice_number ?? "—"}
                            </td>
                            <td className="px-3 py-3 font-mono text-slate-300 whitespace-nowrap">
                              {formatFrenchDate(inv.invoice_date)}
                            </td>
                            <td className="px-3 py-3 font-mono text-slate-300 text-right whitespace-nowrap">
                              {formatAmountDA(inv.subtotal, "DA")}
                            </td>
                            <td className="px-3 py-3 font-mono font-semibold text-slate-100 text-right whitespace-nowrap">
                              {formatAmountDA(inv.total, "DA")}
                            </td>
                            <td className="px-3 py-3 max-w-[260px]">
                              <div className="flex items-start gap-1.5">
                                <p className="text-[11px] text-slate-300 line-clamp-2 leading-snug">
                                  {inv.short_description ?? "—"}
                                </p>
                                {inv.short_description && (
                                  <button
                                    type="button"
                                    onClick={(e) => copyRowDescription(e, inv)}
                                    title="Copy French description"
                                    className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-indigo-300"
                                  >
                                    {copiedId === inv.id ? (
                                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.className}`}
                                >
                                  {inv.status === "verified" && (
                                    <CheckCircle2 className="w-3 h-3" />
                                  )}
                                  {inv.status === "needs_review" && (
                                    <AlertTriangle className="w-3 h-3" />
                                  )}
                                  {badge.label}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setReglementInvoices([inv]);
                                  }}
                                  title="Créer Règlement de Facture (Imprimer A4)"
                                  className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-1 text-emerald-300 hover:bg-emerald-500/20 transition"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Visual Analytics */}
            <AnalyticsCharts stats={stats} />
          </div>

          {/* Right Column: SQL Analytics Chat */}
          <div className="xl:col-span-4 xl:sticky xl:top-20">
            <AnalyticsChat
              apiKey={apiKey}
              model={model}
              invoiceCount={stats.totalCount}
            />
          </div>
        </div>
      </main>

      {/* Review / Edit Modal */}
      {selectedInvoice && (
        <InvoiceReviewModal
          invoice={selectedInvoice}
          onClose={() => setSelectedInvoice(null)}
          onSaved={async () => {
            await refreshInvoices();
          }}
          onProceedToReglement={(updatedInv) => {
            setReglementInvoices([updatedInv]);
          }}
        />
      )}

      {/* Printable SENSUS Règlement de Facture Modal */}
      {reglementInvoices && reglementInvoices.length > 0 && (
        <ReglementFactureModal
          invoices={reglementInvoices}
          onClose={() => setReglementInvoices(null)}
        />
      )}

      {/* Gemini API Key Modal */}
      {showKeyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">
                Gemini API Key Settings
              </h3>
              <button
                type="button"
                onClick={() => setShowKeyModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed">
              {hasServerKey
                ? "A server-side GEMINI_API_KEY is already configured in .env.local. You can optionally override it here for this browser."
                : "Enter your Google Gemini API key from Google AI Studio (stored locally in your browser), or add GEMINI_API_KEY=... to .env.local."}
            </p>

            <input
              type="password"
              value={keyDraft}
              onChange={(e) => setKeyDraft(e.target.value)}
              placeholder="AIza..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-slate-100 focus:border-indigo-500 focus:outline-none"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowKeyModal(false)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveApiKey}
                className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
              >
                Save Key
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
