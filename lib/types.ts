/** A saved catalogue item: picked in the billing panel to fill a bill line. */
export type Product = {
  id: string;
  name: string;
  description: string | null;
  selling_price: number; // default price (0 = none)
  created_at: string;
};

export type Customer = {
  id: string;
  name: string;
  phone: string;
  address: string | null;
  created_at: string;
};

/** GPAY is shown as "QR / GPay". SPLIT spreads the bill across any of the other three. */
export type PaymentMode = 'CASH' | 'GPAY' | 'CARD' | 'SPLIT' | 'CREDIT';

/** An older balance (advance order or credit bill) shown on, or collected with, a later bill. */
export type PrevBalance = {
  advanceId: string;
  invoiceId: string; // the invoice created for the advance order ('' while still due)
  amount: number;
  mode: PaymentMode;
  paid?: boolean; // false = carried on the bill as still due (missing = paid)
};

export type OrderRow = {
  prev_balance?: PrevBalance[] | null;
  id: string;
  customer_id: string;
  source: 'ONLINE' | 'OFFLINE';
  status: 'COMPLETED' | 'PENDING';
  is_gst: boolean; // true = GST invoice, false = non-GST bill
  subtotal: number; // GST-exclusive (line price × qty); older bills stored it GST-inclusive
  discount_type: 'PERCENT' | 'FIXED';
  discount_value: number;
  discount_amount: number;
  gst_percentage: number;
  gst_amount: number; // GST charged on (subtotal - discount), added on top
  delivery_fee: number;
  grand_total: number; // = subtotal - discount + delivery
  cash_received: number; // total amount tendered (the single mode's amount, or the sum of the split parts)
  split_cash: number; // cash portion when payment_mode = SPLIT
  split_gpay: number; // QR / GPay portion when payment_mode = SPLIT
  split_card: number; // card portion when payment_mode = SPLIT
  payment_mode: PaymentMode;
  // Credit bills: a due date is set when sold on credit and kept after payment;
  // credit_paid_at stays empty while the money is still owed.
  credit_due_date?: string | null;
  credit_paid_at?: string | null;
  bill_date: string;
  created_at: string;
};

export type OrderItemRow = {
  id: string;
  order_id: string;
  snapshot_name: string;
  snapshot_price: number;
  quantity: number;
  offer_pct: number; // automatic offer applied to this line (0 = none)
  original_price: number | null; // catalogue price before the offer (NULL on older lines)
};

export type OrderWithRelations = OrderRow & {
  customer_name: string;
  customer_phone: string;
  customer_address: string | null;
  customer_gstin?: string | null;
  customer_business?: string | null;
  customer_bank?: BankDetails | null;
  items: OrderItemRow[];
};

export type Expense = {
  id: string;
  title: string;
  category: string;
  amount: number;
  payment_mode: string; // CASH | UPI | CARD | BANK | OTHER
  notes: string | null;
  expense_date: string;
  created_at: string;
};

/** A category in the Expense Tracker; inactive ones are hidden from the add form. */
export type ExpenseCategory = {
  id: string;
  name: string;
  is_active: boolean;
  created_at: string;
};

export type AdvanceOrderStatus = 'PENDING' | 'READY' | 'COMPLETED' | 'CANCELLED';

export type AdvanceOrderRow = {
  id: string;
  customer_id: string;
  status: AdvanceOrderStatus;
  subtotal: number;
  total_amount: number;
  deposit_amount: number;
  deposit_payment_mode: PaymentMode;
  delivery_date: string | null;
  notes: string | null;
  // Bill-level charges at booking; NULL on orders booked before they were stored
  // (see lib/advanceCharges.ts).
  discount_type: 'PERCENT' | 'FIXED' | null;
  discount_value: number | null;
  discount_amount: number | null;
  delivery_fee: number | null;
  is_gst: boolean | null;
  gst_percentage: number | null;
  gst_amount: number | null;
  finalized_order_id: string | null;
  finalized_at: string | null;
  cancelled_at: string | null;
  created_at: string;
};

export type AdvanceOrderItemRow = {
  id: string;
  advance_order_id: string;
  snapshot_name: string;
  snapshot_desc: string | null;
  snapshot_price: number;
  quantity: number;
};

export type AdvanceOrderWithRelations = AdvanceOrderRow & {
  customer_name: string;
  customer_phone: string;
  customer_address: string | null;
  customer_gstin?: string | null;
  customer_business?: string | null;
  customer_bank?: BankDetails | null;
  items: AdvanceOrderItemRow[];
};

export type CartItem = {
  id: string;
  name: string;
  desc: string;
  price: number;
  qty: number;
  offerPct?: number; // automatic catalogue offer applied to this line
  originalPrice?: number | null; // catalogue price before the offer
};

/**
 * Shop / business profile used across the storefront, POS and printed invoices.
 * Stored as a single row in `shop_settings` (id = 'default') and fully
 * editable from the POS → Settings tab.
 */
export type ShopSettings = {
  owner_name: string;
  shop_name: string;
  tagline: string;
  phone: string;
  email: string;
  address: string;
  location: string;
  instagram_url: string;
  business_hours: string;
  services: string;
  gstin: string;
  default_gst_pct: number; // GST % new GST invoices start with
  hsn_code: string; // HSN/SAC on GST invoices; blank hides the column
  // A4 invoice footer: bank details (blank hides the box) and terms, one per line.
  bank_name: string;
  bank_account: string;
  bank_ifsc: string;
  bank_branch: string;
  invoice_terms: string;
  collect_customer_gstin: boolean; // billing asks for the buyer's GSTIN / business name
  invoice_bank_source: BankSource; // whose bank details the invoice prints
  website: string;
  invoice_start_no: number; // lowest number the next tax invoice (INV-n) may take
  accent_color: string; // hex e.g. '#EC1F24' — drives the theme app-wide
  logo_data_url: string | null; // data:image/...; null = use bundled /logo.png
  updated_at?: string;
};

export type BankSource = 'SHOP' | 'CUSTOMER' | 'NONE';

export interface BankDetails {
  name: string;
  account: string;
  ifsc: string;
  branch: string;
}

/** A past customer, with the buyer details last used on their bills. */
export interface SavedCustomer {
  name: string;
  phone: string;
  address: string | null;
  gstin: string | null;
  business: string | null;
  bank: BankDetails | null;
}
