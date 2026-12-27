-- SaveGara migration 017 — Nexus vendor invoicing / CRM receivables.
-- Run ONCE on live D1 BEFORE deploying matching Worker code.
-- Amounts are integer paisa. Issued invoices are immutable in the API;
-- corrections use void (unpaid only) or a linked credit note.
CREATE TABLE IF NOT EXISTS vendor_invoices (
  id TEXT PRIMARY KEY,
  invoice_number TEXT UNIQUE,
  sequence_year INTEGER,
  sequence_number INTEGER,
  vendor_id TEXT NOT NULL REFERENCES vendors(id),
  vendor_number INTEGER,
  vendor_name TEXT NOT NULL,
  vendor_email TEXT,
  vendor_address TEXT,
  vendor_pan TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','issued','partially_paid','paid','void')),
  currency TEXT NOT NULL DEFAULT 'NPR',
  issue_date TEXT NOT NULL,
  supply_date TEXT,
  due_date TEXT NOT NULL,
  payment_terms_days INTEGER NOT NULL DEFAULT 30,
  reference TEXT,
  customer_reference TEXT,
  notes TEXT,
  payment_instructions TEXT,
  seller_profile_json TEXT NOT NULL DEFAULT '{}',
  subtotal_paisa INTEGER NOT NULL DEFAULT 0,
  discount_paisa INTEGER NOT NULL DEFAULT 0,
  taxable_paisa INTEGER NOT NULL DEFAULT 0,
  vat_paisa INTEGER NOT NULL DEFAULT 0,
  total_paisa INTEGER NOT NULL DEFAULT 0,
  paid_paisa INTEGER NOT NULL DEFAULT 0,
  credited_paisa INTEGER NOT NULL DEFAULT 0,
  sent_at TEXT,
  email_provider_id TEXT,
  voided_at TEXT,
  void_reason TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(sequence_year, sequence_number)
);
CREATE INDEX IF NOT EXISTS idx_vendor_invoices_vendor ON vendor_invoices(vendor_id, issue_date DESC);
CREATE INDEX IF NOT EXISTS idx_vendor_invoices_status_due ON vendor_invoices(status, due_date);
CREATE TABLE IF NOT EXISTS vendor_invoice_lines (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES vendor_invoices(id),
  position INTEGER NOT NULL,
  description TEXT NOT NULL,
  category TEXT,
  quantity REAL NOT NULL DEFAULT 1,
  unit TEXT NOT NULL DEFAULT 'service',
  unit_price_paisa INTEGER NOT NULL,
  discount_paisa INTEGER NOT NULL DEFAULT 0,
  vat_rate_bps INTEGER NOT NULL DEFAULT 1300,
  taxable_paisa INTEGER NOT NULL,
  vat_paisa INTEGER NOT NULL,
  total_paisa INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_vendor_invoice_lines_invoice ON vendor_invoice_lines(invoice_id, position);
CREATE TABLE IF NOT EXISTS vendor_invoice_payments (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES vendor_invoices(id),
  amount_paisa INTEGER NOT NULL CHECK(amount_paisa > 0),
  method TEXT NOT NULL,
  reference TEXT,
  received_at TEXT NOT NULL,
  note TEXT,
  recorded_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_vendor_invoice_payments_invoice ON vendor_invoice_payments(invoice_id, received_at);
CREATE TABLE IF NOT EXISTS vendor_credit_notes (
  id TEXT PRIMARY KEY,
  credit_note_number TEXT NOT NULL UNIQUE,
  sequence_year INTEGER NOT NULL,
  sequence_number INTEGER NOT NULL,
  invoice_id TEXT NOT NULL REFERENCES vendor_invoices(id),
  vendor_id TEXT NOT NULL REFERENCES vendors(id),
  issue_date TEXT NOT NULL,
  reason TEXT NOT NULL,
  taxable_paisa INTEGER NOT NULL,
  vat_paisa INTEGER NOT NULL,
  total_paisa INTEGER NOT NULL CHECK(total_paisa > 0),
  sent_at TEXT,
  email_provider_id TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(sequence_year, sequence_number)
);
CREATE INDEX IF NOT EXISTS idx_vendor_credit_notes_invoice ON vendor_credit_notes(invoice_id, issue_date);
