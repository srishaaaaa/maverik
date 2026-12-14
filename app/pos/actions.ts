"use server";

import { dbStore } from "@/lib/dbStore";
import { Product, OrderWithRelations, CartItem, Expense, PaymentMode, AdvanceOrderWithRelations, AdvanceOrderStatus, ShopSettings, ExpenseCategory, BankDetails, SavedCustomer, PrevBalance } from "@/lib/types";
import { normalizeGstin, normalizeHsn } from "@/lib/gst";
import { getShopSettings, saveShopSettings, normalizeHex, DEFAULT_ACCENT, instagramUrl } from "@/lib/shopSettings";
import {
  currentStaffAccess,
  listStaffAccess,
  loginForPasscode,
  normalizePasscode,
  passcodeOwner,
  roleForPasscode,
  setDefaultStaffPanels,
  setPasscode,
  setStaffAccess,
  setStaffPasscode,
  type PosLogin,
  type PosRole,
  type StaffAccessRow,
} from "@/lib/passcodes";
import { sanitizePanels, type PosPanel } from "@/lib/posAccess";

// Helper to serialize Date objects from Postgres to strings
function serialize<T>(data: T): T {
  if (data === null || data === undefined) return data;
  return JSON.parse(JSON.stringify(data));
}

export async function verifyPasscode(
  enteredPasscode: string,
): Promise<{ success: false } | ({ success: true } & PosLogin)> {
  const login = await loginForPasscode(enteredPasscode);
  return login ? { success: true, ...login } : { success: false };
}

/** On reload: the signed-in staff member's current panels, or null to sign them out. */
export async function fetchMyAccess(
  staffId: string | null,
): Promise<{ staffName: string | null; panels: PosPanel[] } | null> {
  return await currentStaffAccess(staffId || null);
}

// Staff access (Settings → Staff Access)
export async function fetchStaffAccess(): Promise<{ defaultPanels: PosPanel[]; staff: StaffAccessRow[] }> {
  return serialize(await listStaffAccess());
}

/** Save the shared staff passcode's panels and each staff member's switch and panels. */
export async function saveStaffAccess(data: {
  defaultPanels: PosPanel[];
  staff: { id: string; enabled: boolean; panels: PosPanel[] }[];
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const lists = [data.defaultPanels, ...data.staff.filter((s) => s.enabled).map((s) => s.panels)];
  if (lists.some((panels) => sanitizePanels(panels).length === 0)) {
    return { ok: false, error: "Every login that can sign in needs at least one panel." };
  }
  await setDefaultStaffPanels(data.defaultPanels);
  for (const s of data.staff) {
    await setStaffAccess(s.id, { enabled: Boolean(s.enabled), panels: s.panels });
  }
  return { ok: true };
}

/** Give a staff member their own login passcode, or remove it (newPasscode null). */
export async function changeStaffPasscode(data: {
  staffId: string;
  currentAdminPasscode: string;
  newPasscode: string | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if ((await roleForPasscode(data.currentAdminPasscode)) !== "admin") {
    return { ok: false, error: "The current admin passcode is incorrect." };
  }
  if (data.newPasscode !== null) {
    const next = normalizePasscode(data.newPasscode);
    if (next.length < 4 || next.length > 32) {
      return { ok: false, error: "Use 4 to 32 characters (spaces are ignored)." };
    }
    const owner = await passcodeOwner(next, { staffId: data.staffId });
    if (owner) return { ok: false, error: `That passcode is already used by ${owner}.` };
  }
  const saved = await setStaffPasscode(data.staffId, data.newPasscode);
  return saved ? { ok: true } : { ok: false, error: "Staff member not found." };
}

/**
 * Change the admin or staff login passcode (Settings → Login Passcodes).
 * The POS has no server session, so every change must carry the current
 * admin passcode, checked here.
 */
export async function changePasscode(data: {
  role: PosRole;
  currentAdminPasscode: string;
  newPasscode: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (data.role !== "admin" && data.role !== "staff") {
    return { ok: false, error: "Unknown passcode type." };
  }
  if ((await roleForPasscode(data.currentAdminPasscode)) !== "admin") {
    return { ok: false, error: "The current admin passcode is incorrect." };
  }
  const next = normalizePasscode(data.newPasscode);
  if (next.length < 4 || next.length > 32) {
    return { ok: false, error: "Use 4 to 32 characters (spaces are ignored)." };
  }
  // Each passcode must open exactly one login.
  const owner = await passcodeOwner(next, { role: data.role });
  if (owner) return { ok: false, error: `That passcode is already used by ${owner}.` };
  await setPasscode(data.role, next);
  return { ok: true };
}

/**
 * Everything the POS screen loads on open, in one request. Next.js dispatches
 * Server Actions one at a time per client, so a client-side Promise.all over
 * six actions ran as six back-to-back round trips; here they run in parallel.
 */
export async function fetchPosData(): Promise<{
  products: Product[];
  orders: OrderWithRelations[];
  expenses: Expense[];
  advanceOrders: AdvanceOrderWithRelations[];
  shopSettings: ShopSettings;
  expenseCategories: ExpenseCategory[];
}> {
  const [products, orders, expenses, advanceOrders, shopSettings, expenseCategories] =
    await Promise.all([
      dbStore.listProducts(),
      dbStore.listOrdersWithRelations(),
      dbStore.listExpenses(),
      dbStore.listAdvanceOrders(),
      getShopSettings(),
      dbStore.listExpenseCategories(),
    ]);
  return serialize({
    products,
    orders,
    expenses,
    advanceOrders,
    shopSettings,
    expenseCategories,
  });
}

// Expense categories (Expense Tracker → Manage)
export async function createExpenseCategory(
  name: string,
): Promise<{ ok: true; category: ExpenseCategory } | { ok: false; error: string }> {
  const clean = (name || "").trim().replace(/\s+/g, " ");
  if (!clean) return { ok: false, error: "Enter a category name." };
  if (clean.length > 60) return { ok: false, error: "Keep the name under 60 characters." };
  const category = await dbStore.addExpenseCategory(clean);
  return category
    ? { ok: true, category: serialize(category) }
    : { ok: false, error: `"${clean}" already exists.` };
}

export async function setExpenseCategoryActive(
  id: string,
  active: boolean,
): Promise<ExpenseCategory | null> {
  return serialize(await dbStore.setExpenseCategoryActive(id, Boolean(active)));
}

export async function removeExpenseCategory(id: string): Promise<void> {
  return await dbStore.deleteExpenseCategory(id);
}

// Catalogue (Billing panel → Add to Catalog)
export async function fetchProducts(): Promise<Product[]> {
  return serialize(await dbStore.listProducts());
}

// Blank or non-numeric form values arrive as NaN; never let them reach SQL.
const num = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

function cleanCatalogItem(data: { name: string; description: string | null; selling_price: number }) {
  const name = (data.name || "").trim();
  if (!name) throw new Error("Item name is required");
  return {
    name,
    description: (data.description || "").trim() || null,
    selling_price: Math.min(99999999.99, Math.max(0, num(data.selling_price))),
  };
}

export async function createProduct(data: {
  name: string;
  description: string | null;
  selling_price: number;
}): Promise<Product> {
  return serialize(await dbStore.addProduct(cleanCatalogItem(data)));
}

export async function editProduct(
  id: string,
  data: { name: string; description: string | null; selling_price: number },
): Promise<Product | null> {
  return serialize(await dbStore.updateProduct(id, cleanCatalogItem(data)));
}

export async function removeProduct(id: string): Promise<void> {
  return await dbStore.deleteProduct(id);
}

// Orders
export async function fetchOrders(): Promise<OrderWithRelations[]> {
  return serialize(await dbStore.listOrdersWithRelations());
}

export async function fetchOrderById(id: string): Promise<OrderWithRelations | null> {
  return serialize(await dbStore.getOrderWithRelations(id));
}

export async function orderIdExists(id: string): Promise<boolean> {
  return await dbStore.orderIdExists(id);
}

export async function fetchSavedCustomers(): Promise<SavedCustomer[]> {
  return serialize(await dbStore.listSavedCustomers());
}

export async function submitOrder(payload: {
  orderId: string;
  customerName: string;
  customerPhone: string;
  customerAddress?: string | null;
  customerGstin?: string | null;
  customerBusiness?: string | null;
  customerBank?: BankDetails | null;
  source: 'ONLINE' | 'OFFLINE';
  isGst: boolean;
  billDate: string;
  items: CartItem[];
  discountType: 'PERCENT' | 'FIXED';
  discountValue: number;
  discountAmount: number;
  gstPercentage: number;
  gstAmount: number;
  deliveryFee: number;
  grandTotal: number;
  cashReceived: number;
  splitCash?: number;
  splitGpay?: number;
  splitCard?: number;
  paymentMode: PaymentMode;
  creditDueDate?: string | null;
  settle?: { advanceOrderId: string; paymentMode: PaymentMode }[];
  carry?: string[];
}): Promise<{ orderId: string; prevBalance: PrevBalance[]; failed: string[] }> {
  const { settle, carry, ...order } = payload;
  // Nothing is received on a credit sale, and it needs a date to be collected by.
  if (order.paymentMode === "CREDIT") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(order.creditDueDate || "") || settle?.length) {
      throw new Error("A credit sale needs a due date and cannot settle earlier balances.");
    }
    Object.assign(order, { cashReceived: 0, splitCash: 0, splitGpay: 0, splitCard: 0 });
  }
  return await dbStore.submitSale(order, settle, carry);
}

export async function settleCredit(
  id: string,
  mode: "CASH" | "GPAY" | "CARD" | "SPLIT",
  split: { cash: number; gpay: number; card: number },
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!["CASH", "GPAY", "CARD", "SPLIT"].includes(mode)) return { ok: false, error: "Choose how it was paid." };
  const order = await dbStore.getOrderWithRelations(id);
  if (!order) return { ok: false, error: "This bill no longer exists." };
  const total = Number(order.grand_total) || 0;
  const num = (v: number) => (Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : 0);
  const parts =
    mode === "SPLIT"
      ? { cash: num(split.cash), gpay: num(split.gpay), card: num(split.card) }
      : { cash: 0, gpay: 0, card: 0 };
  if (mode === "SPLIT" && Math.abs(parts.cash + parts.gpay + parts.card - total) > 0.009) {
    return { ok: false, error: "The split amounts must add up to the bill total." };
  }
  const saved = await dbStore.settleCredit(id, mode, total, parts);
  return saved ? { ok: true } : { ok: false, error: "This bill has already been marked as paid." };
}

export async function updateCreditDueDate(id: string, date: string): Promise<void> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Invalid due date.");
  await dbStore.updateCreditDueDate(id, date);
}

export async function removeOrder(id: string): Promise<void> {
  return await dbStore.deleteOrder(id);
}

// Expenses
export async function fetchExpenses(): Promise<Expense[]> {
  return serialize(await dbStore.listExpenses());
}

export async function createExpense(data: {
  title: string;
  category: string;
  amount: number;
  payment_mode: string;
  notes: string | null;
  expense_date: string;
}): Promise<Expense> {
  return serialize(await dbStore.addExpense(data));
}

export async function editExpense(id: string, data: Partial<Expense>): Promise<Expense | null> {
  return serialize(await dbStore.updateExpense(id, data));
}

export async function removeExpense(id: string): Promise<void> {
  return await dbStore.deleteExpense(id);
}

// Advance Orders (partial-payment holds — not revenue until finalized)
export async function fetchAdvanceOrders(): Promise<AdvanceOrderWithRelations[]> {
  return serialize(await dbStore.listAdvanceOrders());
}

export async function fetchAdvanceOrderById(id: string): Promise<AdvanceOrderWithRelations | null> {
  return serialize(await dbStore.getAdvanceOrder(id));
}

export async function createAdvanceOrder(payload: {
  customerName: string;
  customerPhone: string;
  customerAddress?: string | null;
  customerGstin?: string | null;
  customerBusiness?: string | null;
  customerBank?: BankDetails | null;
  subtotal: number;
  totalAmount: number;
  depositAmount: number;
  depositPaymentMode: PaymentMode;
  deliveryDate: string | null;
  notes: string | null;
  discountType: 'PERCENT' | 'FIXED';
  discountValue: number;
  discountAmount: number;
  deliveryFee: number;
  isGst: boolean;
  gstPercentage: number;
  gstAmount: number;
  items: {
    snapshot_name: string;
    snapshot_desc: string | null;
    snapshot_price: number;
    quantity: number;
  }[];
}): Promise<{ advanceOrderId: string }> {
  return await dbStore.createAdvanceOrder({
    ...payload,
    discountType: payload.discountType === 'PERCENT' ? 'PERCENT' : 'FIXED',
    discountValue: Math.max(0, num(payload.discountValue)),
    discountAmount: Math.max(0, num(payload.discountAmount)),
    deliveryFee: Math.max(0, num(payload.deliveryFee)),
    isGst: Boolean(payload.isGst),
    gstPercentage: Math.max(0, num(payload.gstPercentage)),
    gstAmount: Math.max(0, num(payload.gstAmount)),
  });
}

export async function setAdvanceOrderStatus(id: string, status: AdvanceOrderStatus): Promise<void> {
  return await dbStore.updateAdvanceOrderStatus(id, status);
}

export async function setAdvanceDeliveryDate(id: string, date: string | null): Promise<void> {
  const clean = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
  return await dbStore.updateAdvanceDeliveryDate(id, clean);
}

export async function cancelAdvanceOrder(id: string): Promise<void> {
  return await dbStore.cancelAdvanceOrder(id);
}

export async function removeAdvanceOrder(id: string): Promise<void> {
  return await dbStore.deleteAdvanceOrder(id);
}

export async function finalizeAdvanceOrder(payload: {
  advanceOrderId: string;
  invoiceId: string;
  isGst: boolean;
  gstPercentage: number;
  discountType: 'PERCENT' | 'FIXED';
  discountValue: number;
  discountAmount: number;
  deliveryFee: number;
  paymentMode: PaymentMode;
  billDate: string;
}): Promise<{ orderId: string }> {
  return await dbStore.finalizeAdvanceOrder(payload);
}

// Shop settings (single profile row)
export async function fetchShopSettings(): Promise<ShopSettings> {
  return serialize(await getShopSettings());
}

export async function updateShopSettings(data: ShopSettings): Promise<ShopSettings> {
  const clean: ShopSettings = {
    owner_name: data.owner_name.trim(),
    shop_name: data.shop_name.trim() || "My Shop",
    tagline: data.tagline.trim(),
    phone: data.phone.trim(),
    email: data.email.trim(),
    address: data.address.trim(),
    location: data.location.trim(),
    instagram_url: instagramUrl(data.instagram_url),
    business_hours: data.business_hours.trim(),
    services: data.services.trim(),
    gstin: normalizeGstin(data.gstin),
    hsn_code: normalizeHsn(data.hsn_code).slice(0, 8),
    bank_name: (data.bank_name || "").trim().slice(0, 80),
    bank_account: (data.bank_account || "").trim().slice(0, 40),
    bank_ifsc: (data.bank_ifsc || "").trim().toUpperCase().slice(0, 20),
    bank_branch: (data.bank_branch || "").trim().slice(0, 80),
    invoice_terms: (data.invoice_terms || "").trim().slice(0, 2000),
    website: (data.website || "").trim().slice(0, 120),
    collect_customer_gstin: Boolean(data.collect_customer_gstin),
    invoice_bank_source:
      data.invoice_bank_source === "CUSTOMER" || data.invoice_bank_source === "NONE"
        ? data.invoice_bank_source
        : "SHOP",
    invoice_start_no: Math.min(999999999, Math.max(1, Math.floor(Number(data.invoice_start_no) || 1))),
    // 0 < rate <= 100, two decimals; anything else falls back to 18.
    default_gst_pct:
      Number(data.default_gst_pct) > 0 && Number(data.default_gst_pct) <= 100
        ? Math.round(Number(data.default_gst_pct) * 100) / 100
        : 18,
    accent_color: normalizeHex(data.accent_color) || DEFAULT_ACCENT,
    logo_data_url: data.logo_data_url || null,
  };
  return serialize(await saveShopSettings(clean));
}

// Staff logins (Settings → Staff Access). Like passcode changes, adding or
// deleting a staff member must carry the current admin passcode.
export async function createStaffMember(data: {
  currentAdminPasscode: string;
  name: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if ((await roleForPasscode(data.currentAdminPasscode)) !== "admin") {
    return { ok: false, error: "The current admin passcode is incorrect." };
  }
  const name = (data.name || "").trim().replace(/\s+/g, " ");
  if (!name) return { ok: false, error: "Enter the staff member's name." };
  if (name.length > 60) return { ok: false, error: "Keep the name under 60 characters." };
  await dbStore.addStaff(name);
  return { ok: true };
}

export async function deleteStaffMember(data: {
  currentAdminPasscode: string;
  staffId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if ((await roleForPasscode(data.currentAdminPasscode)) !== "admin") {
    return { ok: false, error: "The current admin passcode is incorrect." };
  }
  await dbStore.deleteStaff(data.staffId);
  return { ok: true };
}
