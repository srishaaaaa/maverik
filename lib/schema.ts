import { sql } from './db';

/**
 * Every idempotent table/column change the app has needed since schema.sql.
 *
 * These used to run one statement per round trip on every cold start (~30
 * sequential queries before the first page could load). Now a cold start does
 * a single version lookup, and only when SCHEMA_VERSION is newer than the
 * database's does it send the whole list in one transaction.
 *
 * Adding a migration: append statements to `migrations()` and bump
 * SCHEMA_VERSION. Statements must stay idempotent (IF NOT EXISTS etc.).
 */
const SCHEMA_VERSION = 16;

const migrations = () => [
  sql`
    CREATE TABLE IF NOT EXISTS app_meta (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `,

  // Shop profile (single row).
  sql`
    CREATE TABLE IF NOT EXISTS shop_settings (
      id TEXT PRIMARY KEY,
      owner_name TEXT NOT NULL DEFAULT '',
      shop_name TEXT NOT NULL DEFAULT '',
      tagline TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      instagram_url TEXT NOT NULL DEFAULT '',
      business_hours TEXT NOT NULL DEFAULT '',
      services TEXT NOT NULL DEFAULT '',
      gstin TEXT NOT NULL DEFAULT '',
      logo_data_url TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `,
  sql`ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS accent_color TEXT NOT NULL DEFAULT '#EC1F24'`,
  // v6: HSN/SAC code printed on GST invoices (Settings).
  sql`ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS hsn_code TEXT NOT NULL DEFAULT ''`,
  // v7: GST % that new GST invoices start with (Settings).
  sql`ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS default_gst_pct NUMERIC NOT NULL DEFAULT 18`,
  // v8: bank details and terms printed on A4 invoices (Settings).
  sql`ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS bank_name TEXT NOT NULL DEFAULT ''`,
  sql`ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS bank_account TEXT NOT NULL DEFAULT ''`,
  sql`ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS bank_ifsc TEXT NOT NULL DEFAULT ''`,
  sql`ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS bank_branch TEXT NOT NULL DEFAULT ''`,
  sql`ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS invoice_terms TEXT NOT NULL DEFAULT 'Custom-printed items are made to order and are non-returnable.'`,

  // Catalogue items: name, description and default price only.
  sql`DROP TABLE IF EXISTS stock_movements`,
  sql`DROP TABLE IF EXISTS product_variants`,
  sql`DROP TABLE IF EXISTS categories`,
  sql`ALTER TABLE order_items DROP COLUMN IF EXISTS product_id`,
  sql`ALTER TABLE order_items DROP COLUMN IF EXISTS variant_id`,
  sql`ALTER TABLE advance_order_items DROP COLUMN IF EXISTS product_id`,
  sql`ALTER TABLE advance_order_items DROP COLUMN IF EXISTS variant_id`,
  sql`DROP INDEX IF EXISTS idx_products_category`,
  sql`DROP INDEX IF EXISTS idx_products_active`,
  sql`DROP INDEX IF EXISTS idx_products_type`,
  sql`
    ALTER TABLE products
      DROP COLUMN IF EXISTS category, DROP COLUMN IF EXISTS gst_rate, DROP COLUMN IF EXISTS hsn_code,
      DROP COLUMN IF EXISTS item_type, DROP COLUMN IF EXISTS cost_price, DROP COLUMN IF EXISTS current_stock,
      DROP COLUMN IF EXISTS low_stock_alert, DROP COLUMN IF EXISTS offer_discount_pct,
      DROP COLUMN IF EXISTS offer_price, DROP COLUMN IF EXISTS is_active, DROP COLUMN IF EXISTS tamil_name,
      DROP COLUMN IF EXISTS barcode, DROP COLUMN IF EXISTS has_variants
  `,

  // Invoice lines: offer snapshot (older bills).
  sql`ALTER TABLE order_items ADD COLUMN IF NOT EXISTS offer_pct NUMERIC NOT NULL DEFAULT 0`,
  sql`ALTER TABLE order_items ADD COLUMN IF NOT EXISTS original_price NUMERIC`,

  // Customers: upsertCustomer needs phone to be UNIQUE. Collapse historical
  // duplicates onto the oldest row first, then promote the index.
  sql`
    DELETE FROM customers c
    USING customers d
    WHERE c.phone = d.phone
      AND c.id > d.id
  `,
  sql`DROP INDEX IF EXISTS idx_customers_phone`,
  sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_phone ON customers (phone)`,

  // Card payments and split across cash / QR / card.
  sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS split_card NUMERIC NOT NULL DEFAULT 0`,
  sql`ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_mode_check`,
  sql`
    ALTER TABLE orders ADD CONSTRAINT orders_payment_mode_check
    CHECK (payment_mode IN ('CASH', 'GPAY', 'CARD', 'SPLIT', 'CREDIT'))
  `,
  sql`ALTER TABLE advance_orders DROP CONSTRAINT IF EXISTS advance_orders_deposit_payment_mode_check`,
  sql`
    ALTER TABLE advance_orders ADD CONSTRAINT advance_orders_deposit_payment_mode_check
    CHECK (deposit_payment_mode IN ('CASH', 'GPAY', 'CARD', 'SPLIT'))
  `,

  // Advance orders: bill-level charges stored at booking.
  sql`ALTER TABLE advance_orders ADD COLUMN IF NOT EXISTS discount_type TEXT`,
  sql`ALTER TABLE advance_orders ADD COLUMN IF NOT EXISTS discount_value NUMERIC`,
  sql`ALTER TABLE advance_orders ADD COLUMN IF NOT EXISTS discount_amount NUMERIC`,
  sql`ALTER TABLE advance_orders ADD COLUMN IF NOT EXISTS delivery_fee NUMERIC`,
  sql`ALTER TABLE advance_orders ADD COLUMN IF NOT EXISTS is_gst BOOLEAN`,
  sql`ALTER TABLE advance_orders ADD COLUMN IF NOT EXISTS gst_percentage NUMERIC`,
  sql`ALTER TABLE advance_orders ADD COLUMN IF NOT EXISTS gst_amount NUMERIC`,

  // Staff logins.
  sql`
    CREATE TABLE IF NOT EXISTS staff (
      id           TEXT PRIMARY KEY,
      name         TEXT NOT NULL,
      role         TEXT NOT NULL DEFAULT '',
      phone        TEXT NOT NULL DEFAULT '',
      is_active    BOOLEAN NOT NULL DEFAULT TRUE,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `,
  // v2: per-staff POS login and the panels each staff member may open
  // (NULL panels = the shared staff passcode's panels).
  sql`ALTER TABLE staff ADD COLUMN IF NOT EXISTS pos_passcode_hash TEXT`,
  sql`ALTER TABLE staff ADD COLUMN IF NOT EXISTS pos_panels TEXT[]`,
  // Admin switch: a staff member can sign in only while POS access is on.
  sql`ALTER TABLE staff ADD COLUMN IF NOT EXISTS pos_enabled BOOLEAN NOT NULL DEFAULT false`,

  // v4: expense categories managed in the Expense Tracker (were a fixed list).
  sql`
    CREATE TABLE IF NOT EXISTS expense_categories (
      id          TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      is_active   BOOLEAN NOT NULL DEFAULT true,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `,
  sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_expense_categories_name ON expense_categories (lower(name))`,
  // Start from the old preset list plus every category already used on an expense.
  sql`
    INSERT INTO expense_categories (id, name)
    SELECT gen_random_uuid()::text, name FROM (
      SELECT unnest(ARRAY[
        'Stock Purchase', 'Rent', 'Salaries', 'Utilities', 'Electricity', 'Transport',
        'Marketing', 'Repairs & Maintenance', 'Taxes & Fees', 'Miscellaneous'
      ]) AS name
      UNION
      SELECT DISTINCT trim(category) FROM expenses WHERE trim(category) <> ''
    ) seed
    ON CONFLICT DO NOTHING
  `,

  // v16: deposits are renumbered DEP-01, DEP-02, so an advance order can be renamed with its items.
  sql`
    ALTER TABLE advance_order_items
      DROP CONSTRAINT IF EXISTS advance_order_items_advance_order_id_fkey,
      ADD CONSTRAINT advance_order_items_advance_order_id_fkey
        FOREIGN KEY (advance_order_id) REFERENCES advance_orders (id) ON DELETE CASCADE ON UPDATE CASCADE
  `,

  // v15: every bill takes the next INV-n number. Renumbering must be able to
  // rename an order and carry its items along, and old links keep working
  // through order_id_map.
  sql`
    ALTER TABLE order_items
      DROP CONSTRAINT IF EXISTS order_items_order_id_fkey,
      ADD CONSTRAINT order_items_order_id_fkey
        FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE ON UPDATE CASCADE
  `,
  sql`
    CREATE TABLE IF NOT EXISTS order_id_map (
      old_id TEXT PRIMARY KEY,
      new_id TEXT NOT NULL,
      renumbered_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `,

  // v14: sales on credit, and the Outstanding Credits panel for staff who bill.
  sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS credit_due_date DATE`,
  sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS credit_paid_at TIMESTAMPTZ`,
  // Guarded by the old version number, so a panel an admin later unticks stays off.
  sql`
    UPDATE staff SET pos_panels = array_append(pos_panels, 'credits')
    WHERE 'billing' = ANY(pos_panels) AND NOT 'credits' = ANY(pos_panels)
      AND COALESCE((SELECT value::int FROM app_meta WHERE key = 'schema_version'), 0) < 14
  `,
  sql`
    UPDATE app_meta SET value = (value::jsonb || '["credits"]'::jsonb)::text
    WHERE key = 'staff_default_panels' AND value::jsonb @> '["billing"]'::jsonb
      AND NOT value::jsonb @> '["credits"]'::jsonb
      AND COALESCE((SELECT value::int FROM app_meta WHERE key = 'schema_version'), 0) < 14
  `,

  // v9: running document numbers, shop website and customer GSTIN.
  sql`CREATE TABLE IF NOT EXISTS doc_counters (key TEXT PRIMARY KEY, value INTEGER NOT NULL)`,
  sql`ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS website TEXT NOT NULL DEFAULT ''`,
  sql`ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS invoice_start_no INTEGER NOT NULL DEFAULT 1`,
  sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_gstin TEXT`,
  sql`ALTER TABLE advance_orders ADD COLUMN IF NOT EXISTS customer_gstin TEXT`,
  // v10: business buyer's trade name.
  sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_business TEXT`,
  sql`ALTER TABLE advance_orders ADD COLUMN IF NOT EXISTS customer_business TEXT`,
  // v11: what invoices carry about the buyer (Settings), and the buyer's bank.
  sql`ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS collect_customer_gstin BOOLEAN NOT NULL DEFAULT true`,
  sql`ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS invoice_bank_source TEXT NOT NULL DEFAULT 'SHOP'`,
  sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_bank JSONB`,
  sql`ALTER TABLE advance_orders ADD COLUMN IF NOT EXISTS customer_bank JSONB`,
  // v12: each bill keeps the name and address it was made with, so editing a
  // customer later does not rewrite old invoices.
  sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS bill_name TEXT`,
  sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS bill_address TEXT`,
  sql`ALTER TABLE advance_orders ADD COLUMN IF NOT EXISTS bill_name TEXT`,
  sql`ALTER TABLE advance_orders ADD COLUMN IF NOT EXISTS bill_address TEXT`,
  // Existing bills take what they show today (runs once: later rows are filled).
  sql`
    UPDATE orders o SET bill_name = c.name, bill_address = c.address
    FROM customers c WHERE c.id = o.customer_id AND o.bill_name IS NULL
  `,
  sql`
    UPDATE advance_orders a SET bill_name = c.name, bill_address = c.address
    FROM customers c WHERE c.id = a.customer_id AND a.bill_name IS NULL
  `,

  // v13: advance balances collected along with a bill.
  sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS prev_balance JSONB`,

  sql`
    INSERT INTO app_meta (key, value) VALUES ('schema_version', ${String(SCHEMA_VERSION)})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
  `,
];

async function currentVersion(): Promise<number> {
  try {
    const rows = (await sql`SELECT value FROM app_meta WHERE key = 'schema_version'`) as {
      value: string;
    }[];
    return Number(rows[0]?.value) || 0;
  } catch {
    return 0; // app_meta does not exist yet
  }
}

let ready: Promise<void> | null = null;

/**
 * Resolves once the database is on SCHEMA_VERSION. Shared by every caller in
 * this server process, so concurrent requests wait on the same check. Never
 * throws: on failure it logs, lets the request continue, and retries next call.
 */
export function ensureSchema(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      if ((await currentVersion()) >= SCHEMA_VERSION) return;
      await sql.transaction(migrations());
    })().catch((err) => {
      console.error('Failed to migrate database schema:', err);
      ready = null;
    });
  }
  return ready;
}
