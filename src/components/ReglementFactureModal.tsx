"use client";

import { useEffect, useMemo, useState } from "react";
import {
  buildDefaultFrenchDescription,
  formatAmountDA,
  formatFrenchDate,
  type InvoiceRecord,
} from "@/lib/schema";
import { FileCheck2, Plus, Printer, RotateCcw, Trash2, X } from "lucide-react";

interface ReglementFactureModalProps {
  invoices: InvoiceRecord[];
  onClose: () => void;
}

function getTodayFrench(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, "0");
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const yyyy = now.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function buildInitialBodyText(invoices: InvoiceRecord[]): string {
  if (invoices.length === 1) {
    const inv = invoices[0];
    return (
      inv.short_description?.trim() ||
      buildDefaultFrenchDescription(inv.vendor_name, inv.item_nature)
    );
  }
  const vendors = Array.from(new Set(invoices.map((i) => i.vendor_name))).join(
    ", "
  );
  return `Nous vous transmettons ci-joint, les factures dûment ordonnancées concernant les prestations et achats effectués auprès de : ${vendors}.`;
}

export function ReglementFactureModal({
  invoices,
  onClose,
}: ReglementFactureModalProps) {
  const currentYear = new Date().getFullYear();
  const defaultCount = String(invoices.length).padStart(2, "0");
  const defaultPjLine1 =
    invoices.length === 1
      ? "01 Facture dûment ordonnancée."
      : `${defaultCount} Factures dûment ordonnancées.`;

  const [city, setCity] = useState("El Eulma");
  const [noteDate, setNoteDate] = useState(getTodayFrench);
  const [noteNumber, setNoteNumber] = useState(`___/SENSUS/${currentYear}`);
  const [recipient, setRecipient] = useState("LE CONTRÔLEUR FINANCIER");
  const [objet, setObjet] = useState("Règlement de facture");
  const [pjLines, setPjLines] = useState<string[]>([
    defaultPjLine1,
    "01 bon de commande N° : __________ du __/__/____.",
  ]);
  const [bodyText, setBodyText] = useState(() =>
    buildInitialBodyText(invoices)
  );
  const [paymentMode, setPaymentMode] = useState("Virement.");
  const [signatory, setSignatory] = useState("LE DIRECTEUR DE PRODUCTION");

  const totalAmount = useMemo(
    () =>
      Math.round(
        invoices.reduce((acc, inv) => acc + (inv.total ?? 0), 0) * 100
      ) / 100,
    [invoices]
  );

  useEffect(() => {
    const onAfterPrint = () => {
      document.body.classList.remove("printing-reglement");
    };
    window.addEventListener("afterprint", onAfterPrint);
    return () => {
      window.removeEventListener("afterprint", onAfterPrint);
      document.body.classList.remove("printing-reglement");
    };
  }, []);

  function handlePrint() {
    document.body.classList.add("printing-reglement");
    window.print();
  }

  function updatePjLine(index: number, value: string) {
    setPjLines((prev) => prev.map((line, i) => (i === index ? value : line)));
  }

  function addPjLine() {
    setPjLines((prev) => [...prev, ""]);
  }

  function removePjLine(index: number) {
    setPjLines((prev) => prev.filter((_, i) => i !== index));
  }

  function resetDefaults() {
    setCity("El Eulma");
    setNoteDate(getTodayFrench());
    setNoteNumber(`___/SENSUS/${currentYear}`);
    setRecipient("LE CONTRÔLEUR FINANCIER");
    setObjet("Règlement de facture");
    setPjLines([
      defaultPjLine1,
      "01 bon de commande N° : __________ du __/__/____.",
    ]);
    setBodyText(buildInitialBodyText(invoices));
    setPaymentMode("Virement.");
    setSignatory("LE DIRECTEUR DE PRODUCTION");
  }

  const visiblePjLines = pjLines.filter((l) => l.trim().length > 0);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-950/95 backdrop-blur-sm">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/90 px-5 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
            <FileCheck2 className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Règlement de Facture — SENSUS SPA (Print Ready A4)
            </h2>
            <p className="text-[11px] text-slate-400">
              {invoices.length}{" "}
              {invoices.length === 1 ? "facture incluse" : "factures incluses"}{" "}
              • Total: {formatAmountDA(totalAmount, "DA")}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={resetDefaults}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 shadow-lg shadow-emerald-600/20"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / Save PDF (A4)
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label="Close Règlement de Facture"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Body: Left Editor Controls + Right Live A4 Preview */}
      <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Left Controls */}
        <div className="lg:col-span-4 border-r border-slate-800 bg-slate-900/60 overflow-y-auto p-4 space-y-3.5 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="text-slate-400">N° de la Note</span>
              <input
                value={noteNumber}
                onChange={(e) => setNoteNumber(e.target.value)}
                placeholder="1854/SENSUS/2026"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Date (DD/MM/YYYY)</span>
              <input
                value={noteDate}
                onChange={(e) => setNoteDate(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="text-slate-400">Ville</span>
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Mode de paiement</span>
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100 focus:border-emerald-500 focus:outline-none"
              >
                <option value="Virement.">Virement.</option>
                <option value="Chèque.">Chèque.</option>
                <option value="Espèces.">Espèces.</option>
                <option value="Virement bancaire.">Virement bancaire.</option>
              </select>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-slate-400">NOTE POUR :</span>
            <input
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-slate-400">OBJET :</span>
            <input
              value={objet}
              onChange={(e) => setObjet(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </label>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Pièces jointes (P.J)</span>
              <button
                type="button"
                onClick={addPjLine}
                className="inline-flex items-center gap-1 text-[11px] text-emerald-300 hover:text-emerald-200"
              >
                <Plus className="w-3 h-3" />
                Add line
              </button>
            </div>
            {pjLines.map((line, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <input
                  value={line}
                  onChange={(e) => updatePjLine(idx, e.target.value)}
                  placeholder="01 bon de commande N° : ..."
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100 focus:border-emerald-500 focus:outline-none"
                />
                {pjLines.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removePjLine(idx)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-rose-300"
                    title="Remove P.J line"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <label className="block space-y-1">
            <span className="text-slate-400">Texte de la note</span>
            <textarea
              rows={5}
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 leading-relaxed text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-slate-400">Signataire</span>
            <input
              value={signatory}
              onChange={(e) => setSignatory(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </label>
        </div>

        {/* Right Live A4 Preview */}
        <div className="lg:col-span-8 overflow-auto bg-slate-800/70 p-4 sm:p-6 flex justify-center items-start">
          <div
            id="reglement-print-sheet"
            className="bg-white text-black shadow-2xl flex flex-col justify-between"
            style={{
              width: "210mm",
              minHeight: "297mm",
              padding: "11mm 14mm 10mm 14mm",
              fontFamily: '"Times New Roman", Times, Georgia, serif',
              boxSizing: "border-box",
            }}
          >
            {/* Top Content Wrapper */}
            <div>
              {/* Header: Logo Left + SENSUS SPA Centered */}
              <div className="relative flex items-start justify-center min-h-[50px] mb-2">
                <img
                  src="/sensus-logo.svg"
                  alt="SENSUS INTERNATIONAL"
                  className="absolute left-0 top-0 h-[44px] w-auto select-none"
                />
                <div
                  className="font-bold tracking-wide text-black pt-0.5"
                  style={{
                    fontFamily: "Arial, Helvetica, sans-serif",
                    fontSize: "10.5pt",
                  }}
                >
                  SENSUS SPA
                </div>
              </div>

              {/* COMPTABILITE / FINANCES Verification Box */}
              <table
                className="w-full border-collapse"
                style={{ border: "1.3px solid #000" }}
              >
                <thead>
                  <tr>
                    <th
                      className="w-1/2 text-center font-bold py-1"
                      style={{
                        border: "1.3px solid #000",
                        fontSize: "10.5pt",
                      }}
                    >
                      COMPTABILITE
                    </th>
                    <th
                      className="w-1/2 text-center font-bold py-1"
                      style={{
                        border: "1.3px solid #000",
                        fontSize: "10.5pt",
                      }}
                    >
                      FINANCES
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td
                      className="w-1/2 align-top"
                      style={{
                        border: "1.3px solid #000",
                        padding: "3px 6px",
                        height: "62px",
                        fontSize: "9.5pt",
                      }}
                    >
                      <div className="flex flex-col justify-between h-full">
                        <div>N° Pces COMPABLES:</div>
                        <div>VISA DU VERIFICATEUR:</div>
                      </div>
                    </td>
                    <td
                      className="w-1/2 align-top"
                      style={{
                        border: "1.3px solid #000",
                        padding: "3px 6px",
                        height: "62px",
                        fontSize: "9.5pt",
                      }}
                    >
                      <div className="flex flex-col justify-between h-full">
                        <div>N° Pces COMPABLES:</div>
                        <div>VISA DU VERIFICATEUR:</div>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* Dashed Separator */}
              <div
                className="w-full"
                style={{
                  borderBottom: "1.6px dashed #000",
                  marginTop: "10px",
                  marginBottom: "18px",
                }}
              />

              {/* City/Date (Right) & Reference N° (Left) */}
              <div
                className="text-right font-bold underline"
                style={{ fontSize: "12pt", paddingRight: "4px" }}
              >
                {city} le : {noteDate}
              </div>

              <div
                className="text-left font-bold underline"
                style={{
                  fontSize: "12pt",
                  marginTop: "6px",
                  paddingLeft: "26px",
                }}
              >
                N° : {noteNumber}
              </div>

              {/* NOTE POUR Title */}
              <div
                className="text-center"
                style={{
                  fontSize: "14pt",
                  marginTop: "24px",
                  marginBottom: "26px",
                  letterSpacing: "0.2px",
                }}
              >
                <span className="font-bold">NOTE POUR :</span> {recipient}
              </div>

              {/* OBJET & P.J */}
              <div
                style={{
                  paddingLeft: "42px",
                  fontSize: "12pt",
                  lineHeight: 1.45,
                }}
              >
                <div className="flex items-baseline gap-4">
                  <span className="font-bold underline shrink-0">OBJET :</span>
                  <span>{objet}</span>
                </div>

                <div className="mt-1">
                  <div className="flex items-baseline gap-3">
                    <span className="font-bold underline shrink-0">P .J</span>
                    <span>:</span>
                  </div>
                  <div style={{ paddingLeft: "30px" }}>
                    {visiblePjLines.map((line, idx) => (
                      <div key={idx} className="flex items-baseline gap-3">
                        <span>-</span>
                        <span>{line}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Body Paragraph */}
              <p
                style={{
                  marginTop: "26px",
                  fontSize: "12pt",
                  lineHeight: 1.5,
                  textAlign: "justify",
                  whiteSpace: "pre-wrap",
                }}
              >
                {bodyText}
              </p>

              {/* Mode de paiement */}
              <div
                style={{
                  marginTop: "18px",
                  paddingLeft: "56px",
                  fontSize: "12pt",
                }}
              >
                <span className="font-bold">Mode de paiement :</span>{" "}
                {paymentMode}
              </div>

              {/* Invoice Table */}
              <table
                className="w-full border-collapse"
                style={{
                  marginTop: "18px",
                  border: "1px solid #000",
                  fontSize: "11.5pt",
                }}
              >
                <thead>
                  <tr style={{ height: "38px" }}>
                    <th
                      className="font-normal text-center"
                      style={{ border: "1px solid #000", width: "9%" }}
                    >
                      Pos.
                    </th>
                    <th
                      className="font-normal text-center"
                      style={{ border: "1px solid #000", width: "18%" }}
                    >
                      N° Facture
                    </th>
                    <th
                      className="font-normal text-center"
                      style={{ border: "1px solid #000", width: "16%" }}
                    >
                      Date
                    </th>
                    <th
                      className="font-normal text-center"
                      style={{ border: "1px solid #000", width: "35%" }}
                    >
                      Fournisseurs
                    </th>
                    <th
                      className="font-normal text-center"
                      style={{ border: "1px solid #000", width: "22%" }}
                    >
                      Montants/ <span className="font-bold">DA</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv, idx) => (
                    <tr key={inv.id} style={{ height: "36px" }}>
                      <td
                        className="text-center font-bold"
                        style={{
                          border: "1px solid #000",
                          padding: "4px 6px",
                        }}
                      >
                        {String(idx + 1).padStart(2, "0")}
                      </td>
                      <td
                        className="text-center font-bold"
                        style={{
                          border: "1px solid #000",
                          padding: "4px 6px",
                        }}
                      >
                        {inv.invoice_number || "—"}
                      </td>
                      <td
                        className="text-center font-bold"
                        style={{
                          border: "1px solid #000",
                          padding: "4px 6px",
                        }}
                      >
                        {formatFrenchDate(inv.invoice_date)}
                      </td>
                      <td
                        className="text-center"
                        style={{
                          border: "1px solid #000",
                          padding: "4px 8px",
                        }}
                      >
                        {inv.vendor_name.toUpperCase()}
                      </td>
                      <td
                        className="text-center font-bold"
                        style={{
                          border: "1px solid #000",
                          padding: "4px 6px",
                        }}
                      >
                        {formatAmountDA(inv.total, "DA")}
                      </td>
                    </tr>
                  ))}
                  {invoices.length > 1 && (
                    <tr style={{ height: "36px" }}>
                      <td
                        colSpan={4}
                        className="text-right font-bold"
                        style={{
                          border: "1px solid #000",
                          padding: "4px 10px",
                        }}
                      >
                        TOTAL
                      </td>
                      <td
                        className="text-center font-bold"
                        style={{
                          border: "1px solid #000",
                          padding: "4px 6px",
                        }}
                      >
                        {formatAmountDA(totalAmount, "DA")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>

              {/* Signatory */}
              <div
                className="text-center font-bold underline"
                style={{
                  marginTop: "24px",
                  fontSize: "13pt",
                  letterSpacing: "0.3px",
                }}
              >
                {signatory}
              </div>
            </div>

            {/* Bottom Footer pinned to bottom of A4 */}
            <div
              className="text-center mt-auto"
              style={{
                borderTop: "1px solid #000",
                paddingTop: "5px",
                fontFamily: "Arial, Helvetica, sans-serif",
                fontSize: "7.2pt",
                lineHeight: 1.45,
                color: "#111",
              }}
            >
              <div>
                SENSUS-Société par actions au Capital Social de 288 600 000 DA
                -Adresse : BP 02 Route de Batna -19600 - EL EULMA - Wilaya de
                Sétif -ALGERIE-
              </div>
              <div>
                TEL 00 213 (0) 36 87 29 63 - 00 213 (0) 36 87 76 34 - FAX : 00
                213 (0) 87 62 25
              </div>
              <div>
                RC N° 05B 0086023 -00/19 - NIF 000519008602385 - N° ART
                19208603930
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
