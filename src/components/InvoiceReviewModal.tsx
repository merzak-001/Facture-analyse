"use client";

import { useState } from "react";
import {
  formatAmountDA,
  formatFrenchDate,
  type InvoiceRecord,
  type NifStatus,
} from "@/lib/schema";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Printer,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";

interface InvoiceReviewModalProps {
  invoice: InvoiceRecord;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onProceedToReglement?: (invoice: InvoiceRecord) => void;
}

function toNumberOrNull(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

export function InvoiceReviewModal({
  invoice,
  onClose,
  onSaved,
  onProceedToReglement,
}: InvoiceReviewModalProps) {
  const [vendorName, setVendorName] = useState(invoice.vendor_name);
  const [vendorNif, setVendorNif] = useState(invoice.vendor_nif ?? "");
  const [nifOfficialName, setNifOfficialName] = useState(
    invoice.nif_official_name ?? ""
  );
  const [nifStatus, setNifStatus] = useState<NifStatus>(invoice.nif_status);
  const [checkingNif, setCheckingNif] = useState(false);
  const [nifFeedback, setNifFeedback] = useState<{
    type: "matched" | "replaced" | "error";
    text: string;
  } | null>(null);
  const [invoiceNumber, setInvoiceNumber] = useState(
    invoice.invoice_number ?? ""
  );
  const [invoiceDate, setInvoiceDate] = useState(invoice.invoice_date ?? "");
  const [subtotal, setSubtotal] = useState(
    invoice.subtotal !== null ? String(invoice.subtotal) : ""
  );
  const [total, setTotal] = useState(
    invoice.total !== null ? String(invoice.total) : ""
  );
  const [itemNature, setItemNature] = useState(invoice.item_nature ?? "");
  const [shortDescription, setShortDescription] = useState(
    invoice.short_description ?? ""
  );
  const [copiedDesc, setCopiedDesc] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function copyDescription() {
    if (!shortDescription.trim()) return;
    await navigator.clipboard.writeText(shortDescription.trim());
    setCopiedDesc(true);
    setTimeout(() => setCopiedDesc(false), 1800);
  }

  async function handleCheckNif() {
    const cleaned = vendorNif.replace(/\D+/g, "");
    if (cleaned.length !== 15 && cleaned.length !== 20) {
      setNifFeedback({
        type: "error",
        text: "NIF must contain 15 or 20 digits.",
      });
      return;
    }

    setCheckingNif(true);
    setNifFeedback(null);
    try {
      const res = await fetch("/api/nif/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nif: cleaned,
          invoiceVendorName: vendorName,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "NIF lookup failed");
      }

      setVendorNif(cleaned);
      if (data.found && data.officialName) {
        setNifOfficialName(data.officialName);
        if (data.comparison?.isSimilar) {
          setNifStatus("matched");
          setNifFeedback({
            type: "matched",
            text: `DGI verified ("${data.officialName}", ${Math.round(
              data.comparison.score * 100
            )}% match) — kept invoice name.`,
          });
        } else {
          const originalInvoiceName = (
            invoice.ocr_vendor_name || vendorName
          ).trim();
          const isUnknown =
            !originalInvoiceName ||
            originalInvoiceName.toLowerCase() === "unknown supplier" ||
            originalInvoiceName.toLowerCase() === "unknown vendor";
          const formatted = isUnknown
            ? data.officialName
            : `${data.officialName} (${originalInvoiceName})`;
          setVendorName(formatted);
          setNifStatus("replaced");
          setNifFeedback({
            type: "replaced",
            text: `Name mismatch — updated supplier to "${formatted}" and marked as NIF Replaced.`,
          });
        }
      } else {
        setNifOfficialName("");
        setNifStatus(data.status === "error" ? "error" : "not_found");
        setNifFeedback({
          type: "error",
          text: data.message || "NIF not found on nifenligne.mf.gov.dz.",
        });
      }
    } catch (err) {
      setNifFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to verify NIF",
      });
    } finally {
      setCheckingNif(false);
    }
  }

  async function handleSave(
    markVerified: boolean,
    proceedToReglement = false
  ) {
    setSaving(true);
    setError(null);
    try {
      const ht = toNumberOrNull(subtotal);
      const ttc = toNumberOrNull(total);
      const computedTax =
        ht !== null && ttc !== null && ttc >= ht
          ? Math.round((ttc - ht) * 100) / 100
          : invoice.tax;

      const res = await fetch(`/api/invoices/${invoice.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vendor_name: vendorName,
          vendor_nif: vendorNif.replace(/\D+/g, "") || null,
          nif_official_name: nifOfficialName.trim() || null,
          nif_status: nifStatus,
          invoice_number: invoiceNumber.trim() || null,
          invoice_date: invoiceDate.trim() || null,
          currency: "DA",
          subtotal: ht,
          tax: computedTax,
          total: ttc,
          item_nature: itemNature.trim() || null,
          short_description: shortDescription.trim() || null,
          markVerified,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to update invoice");
      }
      await onSaved();
      onClose();
      if (proceedToReglement && onProceedToReglement && data.invoice) {
        onProceedToReglement(data.invoice as InvoiceRecord);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/invoices/${invoice.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to delete invoice");
      }
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div>
            <h3 className="text-base font-semibold text-slate-100">
              Inspect & Edit Invoice #{invoice.id}
            </h3>
            <p className="text-xs text-slate-400 truncate max-w-md">
              {invoice.file_name} • Confidence: {invoice.confidence}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {invoice.layout_notes && (
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs text-slate-300">
              <span className="font-semibold text-slate-200">Scan Layout:</span>{" "}
              {invoice.layout_notes}
            </div>
          )}

          {nifStatus === "replaced" && (
            <div className="rounded-lg border border-cyan-400/40 bg-cyan-500/10 p-3 space-y-1 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-cyan-200">
                <ShieldCheck className="w-3.5 h-3.5" />
                Marked: Official DGI NIF Name Applied
              </div>
              {invoice.ocr_vendor_name && (
                <div className="text-cyan-100/80">
                  Invoice OCR name:{" "}
                  <span className="font-medium line-through opacity-80">
                    {invoice.ocr_vendor_name}
                  </span>
                </div>
              )}
              {nifOfficialName && (
                <div className="text-cyan-100">
                  DGI NIF official name:{" "}
                  <span className="font-semibold">{nifOfficialName}</span>
                </div>
              )}
            </div>
          )}

          {invoice.validation_notes.length > 0 && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5" />
                Validation Findings
              </div>
              <ul className="list-disc list-inside text-xs text-amber-200/90 space-y-0.5">
                {invoice.validation_notes.map((note, idx) => (
                  <li key={idx}>{note}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1 sm:col-span-2">
              <span className="text-slate-400">Fournisseur (Supplier Name)</span>
              <input
                value={vendorName}
                onChange={(e) => setVendorName(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </label>

            <div className="space-y-1 sm:col-span-2">
              <span className="text-slate-400">
                NIF du Fournisseur (15 or 20 digits — DGI Verification)
              </span>
              <div className="flex gap-2">
                <input
                  value={vendorNif}
                  onChange={(e) => setVendorNif(e.target.value)}
                  placeholder="e.g. 000216001808337"
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100 focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleCheckNif}
                  disabled={checkingNif}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-2 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50 whitespace-nowrap"
                >
                  {checkingNif ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  )}
                  Verify on DGI
                </button>
              </div>
              {nifOfficialName && !nifFeedback && (
                <p className="text-[11px] text-slate-400">
                  Official DGI name:{" "}
                  <span className="text-slate-200 font-medium">
                    {nifOfficialName}
                  </span>{" "}
                  ({nifStatus})
                </p>
              )}
              {nifFeedback && (
                <p
                  className={`text-[11px] ${
                    nifFeedback.type === "matched"
                      ? "text-emerald-300"
                      : nifFeedback.type === "replaced"
                      ? "text-cyan-300"
                      : "text-rose-300"
                  }`}
                >
                  {nifFeedback.text}
                </p>
              )}
            </div>

            <label className="space-y-1">
              <span className="text-slate-400">N° Facture</span>
              <input
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder="e.g. 00021/2026"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">
                Date Facture (YYYY-MM-DD or DD/MM/YYYY)
              </span>
              <input
                value={invoiceDate}
                onChange={(e) => setInvoiceDate(e.target.value)}
                placeholder="25/11/2026"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">Montant HT (DA)</span>
              <input
                type="number"
                step="0.01"
                value={subtotal}
                onChange={(e) => setSubtotal(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-400">Montant TTC (DA)</span>
              <input
                type="number"
                step="0.01"
                value={total}
                onChange={(e) => setTotal(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono font-semibold text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </label>

            <label className="space-y-1 sm:col-span-2">
              <span className="text-slate-400">
                Nature courte des achats (Item Nature)
              </span>
              <input
                value={itemNature}
                onChange={(e) => setItemNature(e.target.value)}
                placeholder="e.g. fournitures informatiques et maintenance"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </label>

            <div className="space-y-1 sm:col-span-2">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">
                  Description courte (pour la Note)
                </span>
                <button
                  type="button"
                  onClick={copyDescription}
                  className="inline-flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200"
                >
                  {copiedDesc ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      Copy French Text
                    </>
                  )}
                </button>
              </div>
              <textarea
                rows={3}
                value={shortDescription}
                onChange={(e) => setShortDescription(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs leading-relaxed text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Ready-to-use Note Table Preview */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Note Table Preview
            </div>
            <div className="overflow-x-auto rounded-lg border border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-900 text-slate-400">
                  <tr>
                    <th className="px-2.5 py-1.5">Pos.</th>
                    <th className="px-2.5 py-1.5">N° Facture</th>
                    <th className="px-2.5 py-1.5">Date</th>
                    <th className="px-2.5 py-1.5">Fournisseurs</th>
                    <th className="px-2.5 py-1.5 text-right">
                      Montants TTC/DA
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="bg-slate-950 text-slate-200">
                    <td className="px-2.5 py-1.5 font-mono">01</td>
                    <td className="px-2.5 py-1.5 font-mono">
                      {invoiceNumber || "—"}
                    </td>
                    <td className="px-2.5 py-1.5 font-mono">
                      {formatFrenchDate(invoiceDate)}
                    </td>
                    <td className="px-2.5 py-1.5">{vendorName || "—"}</td>
                    <td className="px-2.5 py-1.5 font-mono font-semibold text-right">
                      {formatAmountDA(toNumberOrNull(total), "DA")}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 px-5 py-3.5 bg-slate-950/50">
          <button
            onClick={handleDelete}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => handleSave(false)}
              disabled={saving}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
            >
              Save & Re-check
            </button>
            <button
              onClick={() => handleSave(true)}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Save & Verify
            </button>
            {onProceedToReglement && (
              <button
                onClick={() => handleSave(true, true)}
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 shadow-lg shadow-emerald-600/20"
              >
                <Printer className="w-3.5 h-3.5" />
                Règlement de Facture
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
