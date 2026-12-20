-- =====================================================================
--  MAAVIKS DTF — POS & INVENTORY SCHEMA
--  Target: PostgreSQL 15+ (Neon serverless)
--
--  HOW TO USE
--  1. Neon Console -> SQL Editor -> New Query
--  2. Paste this file and click Run
--  3. Copy the pooled connection string into .env.local as DATABASE_URL
--
--  Safe on a brand-new database. For an EXISTING database run the
--  UPGRADE block at the very bottom instead.
-- =====================================================================

-- CATALOGUE (items picked in the billing panel) -------------------------
CREATE TABLE IF NOT EXISTS products (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  description   TEXT,
  selling_price NUMERIC NOT NULL DEFAULT 0,   -- default price (0 = none)
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- CUSTOMERS -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS customers (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  phone      TEXT NOT NULL,
  address    TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- UNIQUE is required: the POS upserts customers with ON CONFLICT (phone).
CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_phone ON customers (phone);

-- ORDERS (invoices) -----------------------------------------------------
CREATE TABLE IF NOT EXISTS orders (
  id               TEXT PRIMARY KEY,
  customer_id      TEXT NOT NULL REFERENCES customers (id),
  source           TEXT NOT NULL DEFAULT 'OFFLINE'
                   CHECK (source IN ('ONLINE', 'OFFLINE')),
  status           TEXT NOT NULL DEFAULT 'COMPLETED'
                   CHECK (status IN ('COMPLETED', 'PENDING')),
  is_gst           BOOLEAN NOT NULL DEFAULT FALSE,

  -- subtotal is GST-exclusive; grand_total = subtotal - discount + gst_amount + delivery_fee
  subtotal         NUMERIC NOT NULL DEFAULT 0,
  discount_type    TEXT NOT NULL DEFAULT 'FIXED'
                   CHECK (discount_type IN ('PERCENT', 'FIXED')),
  discount_value   NUMERIC NOT NULL DEFAULT 0,
  discount_amount  NUMERIC NOT NULL DEFAULT 0,
  gst_percentage   NUMERIC NOT NULL DEFAULT 0,
  gst_amount       NUMERIC NOT NULL DEFAULT 0,
  delivery_fee     NUMERIC NOT NULL DEFAULT 0,
  grand_total      NUMERIC NOT NULL DEFAULT 0,

  cash_received    NUMERIC NOT NULL DEFAULT 0,
  split_cash       NUMERIC NOT NULL DEFAULT 0,
  split_gpay       NUMERIC NOT NULL DEFAULT 0,
  split_card       NUMERIC NOT NULL DEFAULT 0,
  payment_mode     TEXT NOT NULL DEFAULT 'CASH'
                   CHECK (payment_mode IN ('CASH', 'GPAY', 'CARD', 'SPLIT', 'CREDIT')),
  credit_due_date DATE,
  credit_paid_at TIMESTAMPTZ,

  bill_date        DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_orders_customer  ON orders (customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_bill_date ON orders (bill_date DESC);
CREATE INDEX IF NOT EXISTS idx_orders_created   ON orders (created_at DESC);

-- ORDER ITEMS (invoice lines - name/price are snapshotted) --------------
CREATE TABLE IF NOT EXISTS order_items (
  id             TEXT PRIMARY KEY,
  order_id       TEXT NOT NULL REFERENCES orders (id) ON DELETE CASCADE ON UPDATE CASCADE,
  snapshot_name  TEXT NOT NULL,
  snapshot_price NUMERIC NOT NULL DEFAULT 0,
  quantity       NUMERIC NOT NULL DEFAULT 1,
  offer_pct      NUMERIC NOT NULL DEFAULT 0,
  original_price NUMERIC  -- catalogue price before the offer
);

CREATE INDEX IF NOT EXISTS idx_order_items_order   ON order_items (order_id);

-- EXPENSES --------------------------------------------------------------
CREATE TABLE IF NOT EXISTS expenses (
  id            TEXT PRIMARY KEY,
  title         TEXT NOT NULL,
  category      TEXT NOT NULL,
  amount        NUMERIC NOT NULL DEFAULT 0,
  payment_mode  TEXT NOT NULL DEFAULT 'CASH',
  notes         TEXT,
  expense_date  DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses (expense_date DESC);

-- ADVANCE ORDERS (partial-payment holds, revenue only once finalized) ----
CREATE TABLE IF NOT EXISTS advance_orders (
  id                   TEXT PRIMARY KEY,
  customer_id          TEXT NOT NULL REFERENCES customers (id),
  status               TEXT NOT NULL DEFAULT 'PENDING'
                       CHECK (status IN ('PENDING', 'READY', 'COMPLETED', 'CANCELLED')),
  subtotal             NUMERIC NOT NULL DEFAULT 0,
  total_amount         NUMERIC NOT NULL DEFAULT 0,
  deposit_amount       NUMERIC NOT NULL DEFAULT 0,
  deposit_payment_mode TEXT NOT NULL DEFAULT 'CASH'
                       CHECK (deposit_payment_mode IN ('CASH', 'GPAY', 'CARD', 'SPLIT')),
  delivery_date        DATE,
  notes                TEXT,
  -- bill-level charges at booking (NULL on orders booked before they were stored)
  discount_type        TEXT,
  discount_value       NUMERIC,
  discount_amount      NUMERIC,
  delivery_fee         NUMERIC,
  is_gst               BOOLEAN,
  gst_percentage       NUMERIC,
  gst_amount           NUMERIC,
  finalized_order_id   TEXT,
  finalized_at         TIMESTAMPTZ,
  cancelled_at         TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_advance_customer ON advance_orders (customer_id);
CREATE INDEX IF NOT EXISTS idx_advance_status   ON advance_orders (status);

CREATE TABLE IF NOT EXISTS advance_order_items (
  id               TEXT PRIMARY KEY,
  advance_order_id TEXT NOT NULL REFERENCES advance_orders (id) ON DELETE CASCADE ON UPDATE CASCADE,
  snapshot_name    TEXT NOT NULL,
  snapshot_desc    TEXT,
  snapshot_price   NUMERIC NOT NULL DEFAULT 0,
  quantity         NUMERIC NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_advance_items_order
  ON advance_order_items (advance_order_id);

-- STAFF LOGINS ------- ------------------------------------------------------
CREATE TABLE IF NOT EXISTS staff (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  role         TEXT NOT NULL DEFAULT '',
  phone        TEXT NOT NULL DEFAULT '',
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- SHOP SETTINGS (single row, id = 'default') -----------------------------
CREATE TABLE IF NOT EXISTS shop_settings (
  id             TEXT PRIMARY KEY,
  owner_name     TEXT NOT NULL DEFAULT '',
  shop_name      TEXT NOT NULL DEFAULT '',
  tagline        TEXT NOT NULL DEFAULT '',
  phone          TEXT NOT NULL DEFAULT '',
  email          TEXT NOT NULL DEFAULT '',
  address        TEXT NOT NULL DEFAULT '',
  location       TEXT NOT NULL DEFAULT '',
  instagram_url  TEXT NOT NULL DEFAULT '',
  business_hours TEXT NOT NULL DEFAULT '',
  services       TEXT NOT NULL DEFAULT '',
  gstin          TEXT NOT NULL DEFAULT '',
  hsn_code       TEXT NOT NULL DEFAULT '',
  default_gst_pct NUMERIC NOT NULL DEFAULT 18,
  bank_name      TEXT NOT NULL DEFAULT '',
  bank_account   TEXT NOT NULL DEFAULT '',
  bank_ifsc      TEXT NOT NULL DEFAULT '',
  bank_branch    TEXT NOT NULL DEFAULT '',
  invoice_terms  TEXT NOT NULL DEFAULT 'Custom-printed items are made to order and are non-returnable.',
  accent_color   TEXT NOT NULL DEFAULT '#EC1F24',
  logo_data_url  TEXT,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO shop_settings (
  id, owner_name, shop_name, tagline, phone, email,
  address, location, instagram_url, business_hours, services, gstin, logo_data_url, accent_color
) VALUES (
  'default',
  'Gayathri',
  'MAAVIKS DTF',
  '',
  '8072575328 / 8778787656',
  'maaviksdtf@gmail.com',
  'TML Colony, Kattuvalavu, Tiruppur, Tamil Nadu 641604',
  'Tiruppur, Tamil Nadu',
  '',
  'Open Daily',
  '',
  '',
  NULL,
  '#EC1F24'
)
ON CONFLICT (id) DO NOTHING;

-- SANITY CHECK: expect 10 tables, and 'MAAVIKS DTF' in shop_settings
-- SELECT table_name FROM information_schema.tables
--   WHERE table_schema = 'public' ORDER BY table_name;
-- SELECT shop_name, phone, email FROM shop_settings WHERE id = 'default';
