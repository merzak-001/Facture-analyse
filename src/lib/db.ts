import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  buildDefaultFrenchDescription,
  type ConfidenceLevel,
  type DuplicateMatch,
  type InvoiceRecord,
  type InvoiceStatus,
  type NifStatus,
  normalizeCurrency,
  normalizeIsoDate,
  roundMoney,
  validateInvoiceData,
} from "./schema";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "invoices.db");

type RawInvoiceRow = {
  id: number;
  file_name: string;
  file_hash: string;
  file_size: number;
  vendor_name: string;
  vendor_nif: string | null;
  nif_official_name: string | null;
  nif_status: string | null;
  ocr_vendor_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  currency: string;
  subtotal: number | null;
  tax: number | null;
  total: number | null;
  item_nature: string | null;
  short_description: string | null;
  status: string;
  validation_notes: string;
  confidence: string;
  layout_notes: string | null;
  raw_json: string | null;
  created_at: string;
};

const SCHEMA_VERSION = 2;

declare global {
  var __invoiceDb: DatabaseSync | undefined;
  var __invoiceDbSchemaVersion: number | undefined;
}

function initSchema(db: DatabaseSync) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      file_name TEXT NOT NULL,
      file_hash TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      vendor_name TEXT NOT NULL,
      vendor_nif TEXT,
      nif_official_name TEXT,
      nif_status TEXT NOT NULL DEFAULT 'missing',
      ocr_vendor_name TEXT,
      invoice_number TEXT,
      invoice_date TEXT,
      due_date TEXT,
      currency TEXT NOT NULL DEFAULT 'DA',
      subtotal REAL,
      tax REAL,
      total REAL,
      item_nature TEXT,
      short_description TEXT,
      status TEXT NOT NULL DEFAULT 'verified',
      validation_notes TEXT NOT NULL DEFAULT '[]',
      confidence TEXT NOT NULL DEFAULT 'medium',
      layout_notes TEXT,
      raw_json TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_invoices_vendor ON invoices(vendor_name);
    CREATE INDEX IF NOT EXISTS idx_invoices_date ON invoices(invoice_date);
    CREATE INDEX IF NOT EXISTS idx_invoices_hash ON invoices(file_hash);
    CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);
  `);

  // Safe migration for any DB created before item_nature / short_description existed
  const cols = db.prepare("PRAGMA table_info(invoices)").all() as Array<{
    name: string;
  }>;
  const colNames = new Set(cols.map((c) => c.name));
  if (!colNames.has("item_nature")) {
    db.exec("ALTER TABLE invoices ADD COLUMN item_nature TEXT;");
  }
  if (!colNames.has("short_description")) {
    db.exec("ALTER TABLE invoices ADD COLUMN short_description TEXT;");
  }
  if (!colNames.has("vendor_nif")) {
    db.exec("ALTER TABLE invoices ADD COLUMN vendor_nif TEXT;");
  }
  if (!colNames.has("nif_official_name")) {
    db.exec("ALTER TABLE invoices ADD COLUMN nif_official_name TEXT;");
  }
  if (!colNames.has("nif_status")) {
    db.exec("ALTER TABLE invoices ADD COLUMN nif_status TEXT NOT NULL DEFAULT 'missing';");
  }
  if (!colNames.has("ocr_vendor_name")) {
    db.exec("ALTER TABLE invoices ADD COLUMN ocr_vendor_name TEXT;");
  }
}

export function getDb(): DatabaseSync {
  if (!globalThis.__invoiceDb) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const db = new DatabaseSync(DB_PATH);
    initSchema(db);
    globalThis.__invoiceDb = db;
    globalThis.__invoiceDbSchemaVersion = SCHEMA_VERSION;
  } else if (globalThis.__invoiceDbSchemaVersion !== SCHEMA_VERSION) {
    initSchema(globalThis.__invoiceDb);
    globalThis.__invoiceDbSchemaVersion = SCHEMA_VERSION;
  }
  return globalThis.__invoiceDb;
}

function mapRow(row: RawInvoiceRow): InvoiceRecord {
  let notes: string[] = [];
  try {
    const parsed = JSON.parse(row.validation_notes);
    if (Array.isArray(parsed)) {
      notes = parsed.map(String);
    }
  } catch {
    notes = [];
  }

  return {
    id: row.id,
    file_name: row.file_name,
    file_hash: row.file_hash,
    file_size: row.file_size,
    vendor_name: row.vendor_name,
    vendor_nif: row.vendor_nif ?? null,
    nif_official_name: row.nif_official_name ?? null,
    nif_status: (row.nif_status as NifStatus) || "missing",
    ocr_vendor_name: row.ocr_vendor_name ?? null,
    invoice_number: row.invoice_number,
    invoice_date: row.invoice_date,
    due_date: row.due_date,
    currency: normalizeCurrency(row.currency),
    subtotal: row.subtotal,
    tax: row.tax,
    total: row.total,
    item_nature: row.item_nature ?? null,
    short_description: row.short_description ?? null,
    status: (row.status as InvoiceStatus) || "needs_review",
    validation_notes: notes,
    confidence: (row.confidence as ConfidenceLevel) || "medium",
    layout_notes: row.layout_notes,
    raw_json: row.raw_json,
    created_at: row.created_at,
  };
}

export function listInvoices(filters?: {
  status?: string;
  search?: string;
}): InvoiceRecord[] {
  const db = getDb();
  const clauses: string[] = [];
  const params: (string | number)[] = [];

  if (filters?.status && filters.status !== "all") {
    clauses.push("status = ?");
    params.push(filters.status);
  }
  if (filters?.search && filters.search.trim().length > 0) {
    const term = `%${filters.search.trim().toLowerCase()}%`;
    clauses.push(
      "(LOWER(vendor_name) LIKE ? OR LOWER(COALESCE(vendor_nif, '')) LIKE ? OR LOWER(COALESCE(invoice_number, '')) LIKE ? OR LOWER(COALESCE(short_description, '')) LIKE ? OR LOWER(file_name) LIKE ?)"
    );
    params.push(term, term, term, term, term);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const stmt = db.prepare(
    `SELECT * FROM invoices ${whereSql} ORDER BY COALESCE(invoice_date, created_at) DESC, id DESC`
  );
  const rows = stmt.all(...params) as RawInvoiceRow[];
  return rows.map(mapRow);
}

export function getInvoiceById(id: number): InvoiceRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM invoices WHERE id = ?")
    .get(id) as RawInvoiceRow | undefined;
  return row ? mapRow(row) : null;
}

export function findDuplicateInvoice(
  fileHash: string,
  vendorName: string,
  invoiceNumber: string | null,
  excludeId?: number
): DuplicateMatch | null {
  const db = getDb();

  if (fileHash) {
    const hashQuery = excludeId
      ? "SELECT id, file_name FROM invoices WHERE file_hash = ? AND id != ? LIMIT 1"
      : "SELECT id, file_name FROM invoices WHERE file_hash = ? LIMIT 1";
    const hashRow = (
      excludeId
        ? db.prepare(hashQuery).get(fileHash, excludeId)
        : db.prepare(hashQuery).get(fileHash)
    ) as { id: number; file_name: string } | undefined;

    if (hashRow) {
      return {
        id: hashRow.id,
        file_name: hashRow.file_name,
        reason: "identical scanned file (SHA-256 match)",
      };
    }
  }

  if (invoiceNumber && invoiceNumber.trim() && vendorName.trim()) {
    const invNorm = invoiceNumber.trim().toLowerCase();
    const vendorNorm = vendorName.trim().toLowerCase();
    const invQuery = excludeId
      ? "SELECT id, file_name FROM invoices WHERE LOWER(TRIM(vendor_name)) = ? AND LOWER(TRIM(invoice_number)) = ? AND id != ? LIMIT 1"
      : "SELECT id, file_name FROM invoices WHERE LOWER(TRIM(vendor_name)) = ? AND LOWER(TRIM(invoice_number)) = ? LIMIT 1";
    const invRow = (
      excludeId
        ? db.prepare(invQuery).get(vendorNorm, invNorm, excludeId)
        : db.prepare(invQuery).get(vendorNorm, invNorm)
    ) as { id: number; file_name: string } | undefined;

    if (invRow) {
      return {
        id: invRow.id,
        file_name: invRow.file_name,
        reason: `matching supplier & N° Facture (${invoiceNumber.trim()})`,
      };
    }
  }

  return null;
}

export interface NewInvoiceInput {
  file_name: string;
  file_hash: string;
  file_size: number;
  vendor_name: string;
  vendor_nif?: string | null;
  nif_official_name?: string | null;
  nif_status?: NifStatus;
  ocr_vendor_name?: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  currency: string;
  subtotal: number | null;
  tax: number | null;
  total: number | null;
  item_nature: string | null;
  short_description: string | null;
  status: InvoiceStatus;
  validation_notes: string[];
  confidence: ConfidenceLevel;
  layout_notes: string | null;
  raw_json: string | null;
}

export function insertInvoice(input: NewInvoiceInput): InvoiceRecord {
  const db = getDb();
  const createdAt = new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO invoices (
        file_name, file_hash, file_size, vendor_name, vendor_nif,
        nif_official_name, nif_status, ocr_vendor_name, invoice_number,
        invoice_date, due_date, currency, subtotal, tax, total,
        item_nature, short_description,
        status, validation_notes, confidence, layout_notes, raw_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.file_name,
      input.file_hash,
      input.file_size,
      input.vendor_name,
      input.vendor_nif ?? null,
      input.nif_official_name ?? null,
      input.nif_status ?? "missing",
      input.ocr_vendor_name ?? null,
      input.invoice_number,
      input.invoice_date,
      input.due_date,
      input.currency,
      input.subtotal,
      input.tax,
      input.total,
      input.item_nature,
      input.short_description,
      input.status,
      JSON.stringify(input.validation_notes),
      input.confidence,
      input.layout_notes,
      input.raw_json,
      createdAt
    );

  const inserted = getInvoiceById(Number(result.lastInsertRowid));
  if (!inserted) {
    throw new Error("Failed to read inserted invoice record");
  }
  return inserted;
}

export function updateInvoice(
  id: number,
  patch: {
    vendor_name?: string;
    vendor_nif?: string | null;
    nif_official_name?: string | null;
    nif_status?: NifStatus;
    invoice_number?: string | null;
    invoice_date?: string | null;
    due_date?: string | null;
    currency?: string;
    subtotal?: number | null;
    tax?: number | null;
    total?: number | null;
    item_nature?: string | null;
    short_description?: string | null;
    markVerified?: boolean;
  }
): InvoiceRecord | null {
  const existing = getInvoiceById(id);
  if (!existing) return null;

  const vendorName =
    (patch.vendor_name ?? existing.vendor_name).trim() || "Unknown Supplier";
  const vendorNif =
    patch.vendor_nif !== undefined
      ? patch.vendor_nif?.replace(/\D+/g, "") || null
      : existing.vendor_nif;
  const nifOfficialName =
    patch.nif_official_name !== undefined
      ? patch.nif_official_name?.trim() || null
      : existing.nif_official_name;
  const nifStatus: NifStatus = patch.nif_status ?? existing.nif_status;
  const invoiceNumber =
    patch.invoice_number !== undefined
      ? patch.invoice_number?.trim() || null
      : existing.invoice_number;
  const invoiceDate =
    patch.invoice_date !== undefined
      ? normalizeIsoDate(patch.invoice_date)
      : existing.invoice_date;
  const dueDate =
    patch.due_date !== undefined
      ? normalizeIsoDate(patch.due_date)
      : existing.due_date;
  const currency = normalizeCurrency(patch.currency ?? existing.currency);
  const subtotal =
    patch.subtotal !== undefined ? roundMoney(patch.subtotal) : existing.subtotal;
  const tax = patch.tax !== undefined ? roundMoney(patch.tax) : existing.tax;
  const total = patch.total !== undefined ? roundMoney(patch.total) : existing.total;
  const itemNature =
    patch.item_nature !== undefined
      ? patch.item_nature?.trim() || null
      : existing.item_nature;
  const shortDescription =
    patch.short_description !== undefined
      ? patch.short_description?.trim() ||
        buildDefaultFrenchDescription(vendorName, itemNature)
      : existing.short_description;

  const duplicate = patch.markVerified
    ? null
    : findDuplicateInvoice(existing.file_hash, vendorName, invoiceNumber, id);

  const validation = validateInvoiceData(
    {
      vendor_name: vendorName,
      invoice_number: invoiceNumber,
      invoice_date: invoiceDate,
      subtotal,
      tax,
      total,
      short_description: shortDescription,
      confidence: patch.markVerified ? "high" : existing.confidence,
      extraction_warnings: [],
    },
    duplicate
  );

  const finalStatus: InvoiceStatus = patch.markVerified
    ? validation.status === "duplicate"
      ? "duplicate"
      : "verified"
    : validation.status;

  const db = getDb();
  db.prepare(
    `UPDATE invoices SET
      vendor_name = ?,
      vendor_nif = ?,
      nif_official_name = ?,
      nif_status = ?,
      invoice_number = ?,
      invoice_date = ?,
      due_date = ?,
      currency = ?,
      subtotal = ?,
      tax = ?,
      total = ?,
      item_nature = ?,
      short_description = ?,
      status = ?,
      validation_notes = ?,
      confidence = ?
     WHERE id = ?`
  ).run(
    vendorName,
    vendorNif,
    nifOfficialName,
    nifStatus,
    invoiceNumber,
    invoiceDate,
    dueDate,
    currency,
    subtotal,
    tax,
    total,
    itemNature,
    shortDescription,
    finalStatus,
    JSON.stringify(validation.notes),
    patch.markVerified ? "high" : existing.confidence,
    id
  );

  return getInvoiceById(id);
}

export function deleteInvoice(id: number): boolean {
  const db = getDb();
  const res = db.prepare("DELETE FROM invoices WHERE id = ?").run(id);
  return res.changes > 0;
}

export function clearAllInvoices(): void {
  const db = getDb();
  db.exec("DELETE FROM invoices;");
}

export interface DashboardStats {
  totalCount: number;
  verifiedCount: number;
  needsReviewCount: number;
  duplicateCount: number;
  totalHT: number;
  totalTTC: number;
  spendByVendor: {
    vendor_name: string;
    currency: string;
    invoice_count: number;
    total_spend: number;
  }[];
  spendByMonth: {
    month: string;
    currency: string;
    invoice_count: number;
    total_spend: number;
  }[];
}

export function getDashboardStats(): DashboardStats {
  const db = getDb();

  const counts = db
    .prepare(
      `SELECT
        COUNT(*) AS totalCount,
        SUM(CASE WHEN status = 'verified' THEN 1 ELSE 0 END) AS verifiedCount,
        SUM(CASE WHEN status = 'needs_review' OR status = 'error' THEN 1 ELSE 0 END) AS needsReviewCount,
        SUM(CASE WHEN status = 'duplicate' THEN 1 ELSE 0 END) AS duplicateCount
      FROM invoices`
    )
    .get() as {
    totalCount: number;
    verifiedCount: number | null;
    needsReviewCount: number | null;
    duplicateCount: number | null;
  };

  const totals = db
    .prepare(
      `SELECT
        ROUND(COALESCE(SUM(subtotal), 0), 2) AS totalHT,
        ROUND(COALESCE(SUM(total), 0), 2) AS totalTTC
      FROM invoices
      WHERE status != 'duplicate'`
    )
    .get() as {
    totalHT: number | null;
    totalTTC: number | null;
  };

  const spendByVendorRows = db
    .prepare(
      `SELECT
        vendor_name,
        'DA' AS currency,
        COUNT(*) AS invoice_count,
        ROUND(COALESCE(SUM(total), 0), 2) AS total_spend
      FROM invoices
      WHERE status != 'duplicate'
      GROUP BY vendor_name
      ORDER BY total_spend DESC
      LIMIT 10`
    )
    .all() as DashboardStats["spendByVendor"];

  const spendByMonthRows = db
    .prepare(
      `SELECT
        COALESCE(SUBSTR(invoice_date, 1, 7), 'Unknown') AS month,
        'DA' AS currency,
        COUNT(*) AS invoice_count,
        ROUND(COALESCE(SUM(total), 0), 2) AS total_spend
      FROM invoices
      WHERE status != 'duplicate'
      GROUP BY month
      ORDER BY month ASC`
    )
    .all() as DashboardStats["spendByMonth"];

  return {
    totalCount: Number(counts.totalCount ?? 0),
    verifiedCount: Number(counts.verifiedCount ?? 0),
    needsReviewCount: Number(counts.needsReviewCount ?? 0),
    duplicateCount: Number(counts.duplicateCount ?? 0),
    totalHT: Number(totals.totalHT ?? 0),
    totalTTC: Number(totals.totalTTC ?? 0),
    spendByVendor: spendByVendorRows.map((r) => ({
      vendor_name: String(r.vendor_name),
      currency: String(r.currency),
      invoice_count: Number(r.invoice_count),
      total_spend: Number(r.total_spend),
    })),
    spendByMonth: spendByMonthRows.map((r) => ({
      month: String(r.month),
      currency: String(r.currency),
      invoice_count: Number(r.invoice_count),
      total_spend: Number(r.total_spend),
    })),
  };
}

export function seedSampleInvoices(): InvoiceRecord[] {
  const samples: Array<{
    file_name: string;
    vendor_name: string;
    invoice_number: string;
    invoice_date: string;
    subtotal: number;
    tax: number;
    total: number;
    item_nature: string;
    short_description: string;
    confidence: ConfidenceLevel;
    layout_notes: string;
    warnings: string[];
  }> = [
    {
      file_name: "facture_belezregue_00021.pdf",
      vendor_name: "BELEZREGUE Tarek",
      invoice_number: "00021/2026",
      invoice_date: "2026-11-25",
      subtotal: 153530.0,
      tax: 29170.7,
      total: 182700.7,
      item_nature:
        "fournitures pour service informatique, service maintenance et atelier étalonnage",
      short_description:
        "Nous vous transmettons ci-joint, la facture concernant l'achat des fournitures pour service informatique, service maintenance et atelier étalonnage, auprès du fournisseur BELEZREGUE Tarek/EL EULMA.",
      confidence: "high",
      layout_notes: "Facture scannée standard (TVA 19%)",
      warnings: [],
    },
    {
      file_name: "facture_maghreb_it_114.pdf",
      vendor_name: "SARL Maghreb Informatique",
      invoice_number: "FAC-2026-114",
      invoice_date: "2026-11-12",
      subtotal: 245000.0,
      tax: 46550.0,
      total: 291550.0,
      item_nature: "équipements réseau et consommables d'impression",
      short_description:
        "Nous vous transmettons ci-joint, la facture concernant l'achat d'équipements réseau et consommables d'impression, auprès du fournisseur SARL Maghreb Informatique/SETIF.",
      confidence: "high",
      layout_notes: "Facture multi-pages scannée, tableau HT/TVA/TTC en page 2",
      warnings: [],
    },
    {
      file_name: "facture_atlas_etalonnage_089.pdf",
      vendor_name: "EURL Atlas Métrologie",
      invoice_number: "AM-089/26",
      invoice_date: "2026-10-19",
      subtotal: 98000.0,
      tax: 18620.0,
      total: 116620.0,
      item_nature: "prestations d'étalonnage et outillage de laboratoire",
      short_description:
        "Nous vous transmettons ci-joint, la facture concernant des prestations d'étalonnage et outillage de laboratoire, auprès du fournisseur EURL Atlas Métrologie/ALGER.",
      confidence: "high",
      layout_notes: "Facture de prestation avec cachet humide",
      warnings: [],
    },
    {
      file_name: "facture_kamel_pieces_scan_flou.pdf",
      vendor_name: "ETS Kamel Pièces Industrielles",
      invoice_number: "0412/2026",
      invoice_date: "2026-10-28",
      subtotal: 64200.0,
      tax: 12198.0,
      total: 78398.0,
      item_nature: "pièces de rechange pour service maintenance",
      short_description:
        "Nous vous transmettons ci-joint, la facture concernant l'achat de pièces de rechange pour service maintenance, auprès du fournisseur ETS Kamel Pièces Industrielles/EL EULMA.",
      confidence: "medium",
      layout_notes: "Scan thermique légèrement flou sur le total TTC",
      warnings: ["Chiffre du Montant TTC partiellement flou sur le scan."],
    },
    {
      file_name: "facture_belezregue_00021_copie.pdf",
      vendor_name: "BELEZREGUE Tarek",
      invoice_number: "00021/2026",
      invoice_date: "2026-11-25",
      subtotal: 153530.0,
      tax: 29170.7,
      total: 182700.7,
      item_nature:
        "fournitures pour service informatique, service maintenance et atelier étalonnage",
      short_description:
        "Nous vous transmettons ci-joint, la facture concernant l'achat des fournitures pour service informatique, service maintenance et atelier étalonnage, auprès du fournisseur BELEZREGUE Tarek/EL EULMA.",
      confidence: "high",
      layout_notes: "Copie re-scannée de 00021/2026",
      warnings: [],
    },
  ];

  getDb();

  const inserted: InvoiceRecord[] = [];
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const hash = `demo-da-hash-${i}-${s.file_name}`;
    const dup = findDuplicateInvoice(hash, s.vendor_name, s.invoice_number);
    const validation = validateInvoiceData(
      {
        vendor_name: s.vendor_name,
        invoice_number: s.invoice_number,
        invoice_date: s.invoice_date,
        subtotal: s.subtotal,
        tax: s.tax,
        total: s.total,
        short_description: s.short_description,
        confidence: s.confidence,
        extraction_warnings: s.warnings,
      },
      dup
    );

    inserted.push(
      insertInvoice({
        file_name: s.file_name,
        file_hash: hash,
        file_size: 245_000 + i * 31_000,
        vendor_name: s.vendor_name,
        invoice_number: s.invoice_number,
        invoice_date: s.invoice_date,
        due_date: null,
        currency: "DA",
        subtotal: s.subtotal,
        tax: s.tax,
        total: s.total,
        item_nature: s.item_nature,
        short_description: s.short_description,
        status: validation.status,
        validation_notes: validation.notes,
        confidence: s.confidence,
        layout_notes: s.layout_notes,
        raw_json: JSON.stringify(s),
      })
    );
  }
  return inserted;
}

const FORBIDDEN_SQL_REGEX =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX|BEGIN|COMMIT|ROLLBACK)\b/i;

export function executeReadOnlySql(rawSql: string): {
  columns: string[];
  rows: Record<string, unknown>[];
  sql: string;
} {
  getDb();

  const cleaned = rawSql.trim().replace(/;+\s*$/, "");
  if (!cleaned) {
    throw new Error("Empty SQL query.");
  }
  if (cleaned.includes(";")) {
    throw new Error("Only a single SQL SELECT statement is allowed.");
  }
  if (!/^(SELECT|WITH)\b/i.test(cleaned)) {
    throw new Error("Only read-only SELECT or WITH queries are allowed.");
  }
  if (FORBIDDEN_SQL_REGEX.test(cleaned)) {
    throw new Error("Query contains forbidden write or DDL keywords.");
  }

  const roDb = new DatabaseSync(DB_PATH);
  try {
    roDb.exec("PRAGMA query_only = ON;");
    const stmt = roDb.prepare(cleaned);
    const allRows = stmt.all() as Record<string, unknown>[];
    const capped = allRows.slice(0, 200).map((r) => ({ ...r }));
    const columns = capped.length > 0 ? Object.keys(capped[0]) : [];
    return {
      columns,
      rows: capped,
      sql: cleaned,
    };
  } finally {
    roDb.close();
  }
}
