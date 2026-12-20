"use client";

import React, { useState, useRef, useEffect } from "react";
import {
  User,
  Receipt,
  Search,
  X,
  PackagePlus,
  ShoppingBag,
  Trash2,
  Plus,
  TrendingUp,
  Trophy,
  IndianRupee,
  BarChart2,
  Package,
  List,
  Globe,
  Zap,
  Menu,
  Printer,
  History,
  ChevronLeft,
  ChevronRight,
  Percent,
  Calendar,
  Download,
  LogOut,
  Eye,
  EyeOff,
  ShieldCheck,
  Shield,
  Lock,
  Pencil,
  Smartphone,
  Check,
  Wallet,
  TrendingDown,
  Coins,
  Tag,
  Banknote,
  PiggyBank,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Loader2,
  Clock,
  MessageSquare,
  Settings2,
  SlidersHorizontal,
  Undo2,
  Target,
  CheckCircle2,
  MessageCircle,
  FileText,
  Minus,
  CreditCard,
} from "lucide-react";
import {
  verifyPasscode,
  fetchMyAccess,
  fetchOrderById,
  submitOrder,
  removeOrder,
  createProduct,
  editProduct,
  removeProduct,
  createExpense,
  editExpense,
  removeExpense,
  createExpenseCategory,
  setExpenseCategoryActive,
  removeExpenseCategory,
  createAdvanceOrder,
  cancelAdvanceOrder,
  removeAdvanceOrder,
  finalizeAdvanceOrder,
  setAdvanceOrderStatus,
  setAdvanceDeliveryDate,
  fetchPosData,
  fetchShopSettings,
  fetchSavedCustomers,
} from "@/app/pos/actions";
import { Product, Expense, ExpenseCategory, AdvanceOrderWithRelations, AdvanceOrderStatus, ShopSettings } from "@/lib/types";
import { DEFAULT_SHOP_SETTINGS } from "@/lib/shopProfile";
import { Cormorant_Garamond } from "next/font/google";
import type { PosPanel } from "@/lib/posAccess";
import { GSTIN_RE, normalizeGstin } from "@/lib/gst";
import SettingsPanel from "./SettingsPanel";
import OutstandingCredits from "./OutstandingCredits";
import CustomerSuggestInput from "./CustomerSuggestInput";
import { istDate } from "@/lib/dates";
import type { SavedCustomer, PrevBalance } from "@/lib/types";
import { advanceCharges } from "@/lib/advanceCharges";

// Display face for the sign-in screen.
const loginSerif = Cormorant_Garamond({ subsets: ["latin"], weight: ["600"], display: "swap" });

const EXPENSE_PAYMENT_MODES = ["CASH", "UPI", "CARD", "BANK", "OTHER"] as const;

// Payment options available at the point of sale.
// ORDER_PAYMENT_MODES is used for single-mode contexts (advance deposit / balance).
// POS_PAYMENT_MODES adds Split and Credit for full sales at the billing counter.
const ORDER_PAYMENT_MODES = ["CASH", "GPAY", "CARD"] as const;
const POS_PAYMENT_MODES = ["CASH", "GPAY", "CARD", "SPLIT", "CREDIT"] as const;
type OrderPaymentMode = "CASH" | "GPAY" | "CARD" | "SPLIT" | "CREDIT";
// A split bill is paid with any two (or all three) of these.
type SplitMethod = "CASH" | "GPAY" | "CARD";
const SPLIT_METHODS: SplitMethod[] = ["CASH", "GPAY", "CARD"];
const PAYMENT_LABELS: Record<OrderPaymentMode, string> = {
  CASH: "Cash",
  GPAY: "QR / GPay",
  CARD: "Card",
  SPLIT: "Split",
  CREDIT: "Credit",
};

/** "Cash ₹500 + Card ₹700" for a split bill; the plain label otherwise. */
const paymentSummary = (o: {
  paymentMode: OrderPaymentMode;
  splitCash?: number;
  splitGpay?: number;
  splitCard?: number;
}): string => {
  if (o.paymentMode !== "SPLIT") return PAYMENT_LABELS[o.paymentMode];
  const parts = (
    [
      ["CASH", o.splitCash],
      ["GPAY", o.splitGpay],
      ["CARD", o.splitCard],
    ] as const
  ).filter(([, amt]) => (amt || 0) > 0);
  if (parts.length === 0) return "Split";
  return parts
    .map(([m, amt]) => `${PAYMENT_LABELS[m]} ₹${(amt || 0).toLocaleString("en-IN")}`)
    .join(" + ");
};

// Shared date-window test reused by the Expenses tab and the analytics dashboard.
type PeriodKey = "all" | "today" | "week" | "month" | "year" | "custom";
const isDateInPeriod = (
  dateStr: string,
  period: PeriodKey,
  startStr: string,
  endStr: string,
): boolean => {
  const now = new Date();
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return false;
  if (period === "all") return true;
  if (period === "today")
    return (
      d.getDate() === now.getDate() &&
      d.getMonth() === now.getMonth() &&
      d.getFullYear() === now.getFullYear()
    );
  if (period === "week") {
    const start = new Date(now);
    const dow = start.getDay();
    start.setDate(start.getDate() + (dow === 0 ? -6 : 1 - dow)); // Monday start
    start.setHours(0, 0, 0, 0);
    return d >= start;
  }
  if (period === "month")
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  if (period === "year") return d.getFullYear() === now.getFullYear();
  // custom range
  const t = d.getTime();
  const s = startStr ? new Date(startStr) : null;
  if (s) s.setHours(0, 0, 0, 0);
  const e = endStr ? new Date(endStr) : null;
  if (e) e.setHours(23, 59, 59, 999);
  if (s && e) return t >= s.getTime() && t <= e.getTime();
  if (s) return t >= s.getTime();
  if (e) return t <= e.getTime();
  return true;
};

/** A saved catalogue item: name, optional description and default price. */
type CatalogItem = {
  id: string;
  name: string;
  desc?: string;
  price?: number;
};

type OrderItem = {
  id: string;
  name: string;
  desc: string;
  price: number;
  qty: number;
  offerPct?: number; // automatic catalogue offer applied to this line
  originalPrice?: number; // catalogue price before the offer
};

type CompletedOrder = {
  id: string;
  customerName: string;
  customerPhone: string;
  customerAddress?: string | null;
  source: "ONLINE" | "OFFLINE";
  isGst: boolean;
  items: OrderItem[];
  subtotal: number;
  discount: number;
  discountType?: "PERCENT" | "FIXED";
  discountValue?: number;
  gstPercentage?: number;
  gstAmount?: number;
  deliveryFee: number;
  grandTotal: number;
  cashReceived: number;
  splitCash?: number;
  splitGpay?: number;
  splitCard?: number;
  paymentMode: OrderPaymentMode;
  date: string;
  createdAt: string;
  status: "Completed" | "Pending";
  prevBalance?: PrevBalance[];
  creditDueDate?: string | null;
  creditPaidAt?: string | null;
};

/** Sold on credit and not yet collected: not a sale in history or revenue yet. */
const isUnpaidCredit = (o: { creditDueDate?: string | null; creditPaidAt?: string | null }) =>
  Boolean(o.creditDueDate) && !o.creditPaidAt;

// Money actually collected for older balances (unpaid ones are only listed).
const prevBalanceTotal = (list?: PrevBalance[]) =>
  (list || []).filter((d) => d.paid !== false).reduce((acc, d) => acc + Number(d.amount), 0);

/** Matches the item's name or description. */
const catalogMatches = (item: CatalogItem, query: string): boolean => {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [item.name, item.desc].some((field) => (field || "").toLowerCase().includes(q));
};

/** Fill a bill row from a catalogue item. */
const applyCatalogItem = (
  rowId: string,
  item: CatalogItem,
  updateItem: (id: string, field: keyof OrderItem, value: unknown) => void,
) => {
  updateItem(rowId, "name", item.name);
  updateItem(rowId, "desc", item.desc || "");
  updateItem(rowId, "price", item.price ?? 0);
  updateItem(rowId, "offerPct", 0);
  updateItem(rowId, "originalPrice", undefined);
};

export default function POSBilling() {
  const [isAuthorized, setIsAuthorized] = useState<boolean>(false);
  const [role, setRole] = useState<"staff" | "admin" | null>(null);
  // Staff see only the panels the admin granted (Settings → Staff Access).
  const [staffPanels, setStaffPanels] = useState<PosPanel[]>([]);
  const [staffName, setStaffName] = useState<string | null>(null);
  const canSee = (panel: string) =>
    role === "admin" || (role === "staff" && (staffPanels as string[]).includes(panel));
  const [passcode, setPasscode] = useState<string>("");
  const [passcodeError, setPasscodeError] = useState<string>("");
  const [showPasscode, setShowPasscode] = useState<boolean>(false);
  const [isCheckingAuth, setIsCheckingAuth] = useState<boolean>(true);

  const [selectedTab, setActiveTab] = useState<
    "billing" | "orders" | "credits" | "analytics" | "expenses" | "advance" | "settings"
  >("billing");
  // Staff only ever land on a panel they may open; anything else falls back to their first.
  const activeTab =
    role === "staff" && staffPanels.length > 0 && !(staffPanels as string[]).includes(selectedTab)
      ? staffPanels[0]
      : selectedTab;
  // Shop profile (name, contact details, logo) — editable from the Settings tab.
  const [shopSettings, setShopSettings] = useState<ShopSettings>(DEFAULT_SHOP_SETTINGS);
  // The defaults point at the bundled /logo.png, so logos stay hidden until the
  // real settings arrive — otherwise the old logo flashes before the uploaded one.
  const [shopSettingsLoaded, setShopSettingsLoaded] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  // The login screen needs the shop name and logo before the POS data loads.
  useEffect(() => {
    fetchShopSettings()
      .then((s) => applyShopSettings(s))
      .catch((err) => console.error("Could not load shop profile:", err))
      .finally(() => setShopSettingsLoaded(true));
  }, []);
  const [isOnline, setIsOnline] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerAddress, setCustomerAddress] = useState("");
  const [customerGstin, setCustomerGstin] = useState("");
  const [customerBusiness, setCustomerBusiness] = useState("");
  const [customerBank, setCustomerBank] = useState({ name: "", account: "", ifsc: "", branch: "" });
  const [savedCustomers, setSavedCustomers] = useState<SavedCustomer[]>([]);
  const loadSavedCustomers = () => {
    fetchSavedCustomers()
      .then(setSavedCustomers)
      .catch((err) => console.error("Failed to load customers:", err));
  };
  // Picking a suggestion replaces every buyer box, so nothing is left over
  // from whoever was typed before.
  const fillCustomer = (c: SavedCustomer) => {
    setCustomerName(c.name);
    setCustomerPhone(c.phone);
    setCustomerAddress(c.address || "");
    setCustomerGstin(c.gstin || "");
    setCustomerBusiness(c.business || "");
    setCustomerBank(c.bank || { name: "", account: "", ifsc: "", branch: "" });
  };
  const [customOrderDate, setCustomOrderDate] = useState<string>(istDate());
  const [items, setItems] = useState<OrderItem[]>([
    { id: "1", name: "", desc: "", price: 0, qty: 1 },
  ]);
  const [orders, setOrders] = useState<CompletedOrder[]>([]);
  const [creditDueDate, setCreditDueDate] = useState("");
  const salesOrders = orders.filter((o) => !isUnpaidCredit(o));
  const unpaidCredits = orders.filter(isUnpaidCredit);
  const dueCredits = unpaidCredits.filter((o) => (o.creditDueDate || "") <= istDate());

  // Advance orders (partial-payment holds) — separate from real revenue.
  const [advanceOrders, setAdvanceOrders] = useState<AdvanceOrderWithRelations[]>([]);
  const [showAdvanceSaveModal, setShowAdvanceSaveModal] = useState(false);
  const [advDeposit, setAdvDeposit] = useState<number | "">("");
  const [advDeliveryDate, setAdvDeliveryDate] = useState<string>("");
  const [advNotes, setAdvNotes] = useState<string>("");
  const [advDepositPaymentMode, setAdvDepositPaymentMode] = useState<OrderPaymentMode>("CASH");
  const [isSavingAdvance, setIsSavingAdvance] = useState(false);

  const [selectedAdvance, setSelectedAdvance] = useState<AdvanceOrderWithRelations | null>(null);
  const [advanceViewMode, setAdvanceViewMode] = useState<"view" | "receive" | null>(null);
  const [receiveDiscountType, setReceiveDiscountType] = useState<"FIXED" | "PERCENT">("FIXED");
  const [receiveDiscountValue, setReceiveDiscountValue] = useState<number | "">("");
  const [receivePaymentMode, setReceivePaymentMode] = useState<OrderPaymentMode>("CASH");
  const [receiveIsGst, setReceiveIsGst] = useState(false);
  const [receiveGstPct, setReceiveGstPct] = useState<number>(18);
  const [isFinalizing, setIsFinalizing] = useState(false);

  const [advSearchQuery, setAdvSearchQuery] = useState(""); // deposit ID
  const [advSearchName, setAdvSearchName] = useState("");
  const [advSearchPhone, setAdvSearchPhone] = useState("");
  const [advBusyId, setAdvBusyId] = useState<string | null>(null);
  const [advStatusFilter, setAdvStatusFilter] = useState<"ALL" | AdvanceOrderStatus>("ALL");
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [discountType, setDiscountType] = useState<"fixed" | "percent">(
    "fixed",
  );
  const [deliveryFee, setDeliveryFee] = useState<number>(0);
  const [cashReceived, setCashReceived] = useState<number>(0);
  const [paymentMode, setPaymentMode] = useState<OrderPaymentMode>("CASH");
  // Split payment: portions per method (only used when paymentMode === "SPLIT").
  // splitMethods is which of Cash / QR / Card this bill is split between.
  const [splitCash, setSplitCash] = useState<number>(0);
  const [splitGpay, setSplitGpay] = useState<number>(0);
  const [splitCard, setSplitCard] = useState<number>(0);
  const [splitMethods, setSplitMethods] = useState<SplitMethod[]>(["CASH", "GPAY"]);
  const [applyGST, setApplyGST] = useState<boolean>(false);
  const [gstPercentage, setGstPercentage] = useState<number>(18);
  // Default GST % from Settings; bills start with it and can still change it.
  const defaultGstPct = shopSettings.default_gst_pct || 18;
  // Settings → Invoice Fields decides which buyer boxes billing accepts.
  const askGstin = shopSettings.collect_customer_gstin !== false;
  const askBank = shopSettings.invoice_bank_source === "CUSTOMER";
  // Background refreshes re-send the settings; only touch the bill's rate when
  // the default itself changes, so a rate typed on the current bill survives.
  const appliedGstPctRef = useRef<number | null>(null);
  const applyShopSettings = (s: ShopSettings) => {
    setShopSettings(s);
    const pct = s.default_gst_pct || 18;
    if (appliedGstPctRef.current === pct) return;
    appliedGstPctRef.current = pct;
    setGstPercentage(pct);
    setReceiveGstPct(pct);
  };
  const [activeInvoiceId, setActiveInvoiceId] = useState<string | null>(null);
  // Advance-order bill shown in the same preview modal as invoices.
  const [activeAdvanceBillId, setActiveAdvanceBillId] = useState<string | null>(null);
  const [completedBillData, setCompletedBillData] =
    useState<CompletedOrder | null>(null);
  const [isSubmittingOrder, setIsSubmittingOrder] = useState<boolean>(false);
  const [printModalData, setPrintModalData] = useState<{ id: string, type: "invoice" | "advance" } | null>(null);
  const [printPrefs, setPrintPrefs] = useState<{ paper: "thermal" | "a4", size: "58" | "80" | "a4" | "a5" }>({ paper: "thermal", size: "80" });

  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Modal States


  // Analytics filter/navigation states
  const [analyticsPeriod, setAnalyticsPeriod] = useState<
    "all" | "today" | "week" | "month" | "year" | "custom"
  >("all");
  const [analyticsStartDate, setAnalyticsStartDate] = useState<string>(
    istDate(),
  );
  const [analyticsEndDate, setAnalyticsEndDate] = useState<string>(
    istDate(),
  );
  const [analyticsSubTab, setAnalyticsSubTab] = useState<
    "revenue" | "today" | "products" | "coupons"
  >("revenue");
  // Which revenue dashboard is shown: all bills, GST invoices only, or non-GST bills only
  const [analyticsGstFilter, setAnalyticsGstFilter] = useState<
    "all" | "gst" | "nongst"
  >("all");
  const [analyticsSearchPhone, setAnalyticsSearchPhone] = useState("");
  const [productSearchQuery, setProductSearchQuery] = useState("");
  const [couponSearchQuery, setCouponSearchQuery] = useState("");

  // Expense tracker state
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [expTitle, setExpTitle] = useState("");
  // "" = the first active category (derived below as expCategoryValue).
  const [expCategory, setExpCategory] = useState<string>("");
  // Categories are managed in the tracker (Spend by Category → Manage).
  const [expenseCategories, setExpenseCategories] = useState<ExpenseCategory[]>([]);
  const [showExpenseCatManager, setShowExpenseCatManager] = useState(false);
  const [newExpenseCatName, setNewExpenseCatName] = useState("");
  const [expenseCatError, setExpenseCatError] = useState<string | null>(null);
  const [isSavingExpenseCat, setIsSavingExpenseCat] = useState(false);
  const activeExpenseCategories = expenseCategories.filter((c) => c.is_active).map((c) => c.name);
  const expCategoryValue = expCategory || activeExpenseCategories[0] || "General";
  const [expAmount, setExpAmount] = useState<number | "">("");
  const [expPaymentMode, setExpPaymentMode] = useState<string>("CASH");
  const [expNotes, setExpNotes] = useState("");
  const [expDate, setExpDate] = useState<string>(
    istDate(),
  );
  const [isSavingExpense, setIsSavingExpense] = useState(false);
  // Set while the Add Expense form is editing an existing entry.
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [expensePeriod, setExpensePeriod] = useState<
    "all" | "today" | "week" | "month" | "year" | "custom"
  >("month");
  const [expenseStartDate, setExpenseStartDate] = useState<string>(
    istDate(),
  );
  const [expenseEndDate, setExpenseEndDate] = useState<string>(
    istDate(),
  );
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState<string>("ALL");
  const [expenseSearch, setExpenseSearch] = useState("");

  // Sorting states
  const [expenseSortField, setExpenseSortField] = useState<
    "date" | "title" | "category" | "payment_mode" | "amount"
  >("date");
  const [expenseSortOrder, setExpenseSortOrder] = useState<"asc" | "desc">("desc");

  const [orderSortField, setOrderSortField] = useState<
    "date" | "id" | "name" | "total" | "status"
  >("date");
  const [orderSortOrder, setOrderSortOrder] = useState<"asc" | "desc">("desc");

  // Main scroll container ref for resetting scroll to top
  const mainScrollRef = useRef<HTMLElement | null>(null);

  // Whenever activeTab, analyticsSubTab, or analyticsGstFilter changes, reset scroll to top
  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [activeTab, analyticsSubTab, analyticsGstFilter]);

  const handleLogout = () => {
    sessionStorage.removeItem("pos_authorized");
    localStorage.removeItem("pos_authorized");
    sessionStorage.removeItem("pos_role");
    localStorage.removeItem("pos_role");
    sessionStorage.removeItem("pos_staff_id");
    sessionStorage.removeItem("pos_staff_name");
    sessionStorage.removeItem("pos_panels");
    setStaffPanels([]);
    setStaffName(null);
    setRole(null);
    setPasscode("");
    setPasscodeError("");
    setIsAuthorized(false);
  };

  useEffect(() => {
    const prefs = localStorage.getItem("maaviks_print_prefs");
    if (prefs) {
      try {
        setPrintPrefs(JSON.parse(prefs));
      } catch (e) {}
    }

    const auth =
      sessionStorage.getItem("pos_authorized") ||
      localStorage.getItem("pos_authorized");
    const storedRole =
      sessionStorage.getItem("pos_role") || localStorage.getItem("pos_role");

    if (auth === "true") {
      sessionStorage.setItem("pos_authorized", "true");
      if (storedRole) {
        sessionStorage.setItem("pos_role", storedRole);
        setRole(storedRole as "staff" | "admin");
        if (storedRole === "staff") {
          setActiveTab("billing");
          const staffId = sessionStorage.getItem("pos_staff_id");
          setStaffName(sessionStorage.getItem("pos_staff_name"));
          try {
            setStaffPanels(JSON.parse(sessionStorage.getItem("pos_panels") || "[]"));
          } catch {
            setStaffPanels([]);
          }
          // The admin may have changed this login's panels (or removed it) since.
          fetchMyAccess(staffId)
            .then((access) => {
              if (!access) {
                handleLogout();
                return;
              }
              setStaffPanels(access.panels);
              setStaffName(access.staffName);
              sessionStorage.setItem("pos_panels", JSON.stringify(access.panels));
            })
            .catch((err) => console.error("Could not refresh staff access:", err));
        }
      } else {
        setRole("admin");
      }
      setIsAuthorized(true);
    }
    setIsCheckingAuth(false);
  }, []);


  const handleVerifyPasscode = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isVerifying) return;
    setIsVerifying(true);
    let result: Awaited<ReturnType<typeof verifyPasscode>>;
    try {
      result = await verifyPasscode(passcode);
    } catch (err) {
      console.error("Could not verify passcode:", err);
      setPasscodeError("Sign-in is unavailable right now. Check your connection. If it continues, the server may not be reaching the database.");
      return;
    } finally {
      setIsVerifying(false);
    }
    if (result && result.success) {
      sessionStorage.setItem("pos_authorized", "true");
      sessionStorage.setItem("pos_role", result.role);
      setRole(result.role);
      if (result.role === "staff") {
        sessionStorage.setItem("pos_staff_id", result.staffId ?? "");
        sessionStorage.setItem("pos_staff_name", result.staffName ?? "");
        sessionStorage.setItem("pos_panels", JSON.stringify(result.panels));
        setStaffPanels(result.panels);
        setStaffName(result.staffName);
        setActiveTab(result.panels[0] ?? "billing");
      }
      setIsAuthorized(true);
      setPasscode("");
      setPasscodeError("");
    } else {
      setPasscodeError("Incorrect passcode. Please try again.");
    }
  };


  const productToCatalogItem = (p: Product): CatalogItem => ({
    id: p.id,
    name: p.name,
    desc: p.description || undefined,
    price: Number(p.selling_price) || undefined,
  });

  const fetchData = async () => {
    setIsRefreshing(true);
    try {
      // One action: actions run one at a time per client, so six separate
      // calls would queue behind each other.
      const {
        products: productsData,
        orders: ordersData,
        expenses: expensesData,
        advanceOrders: advanceData,
        shopSettings: shopData,
        expenseCategories: expenseCategoryData,
      } = await fetchPosData();
      setExpenseCategories(expenseCategoryData);
      applyShopSettings(shopData);
      setShopSettingsLoaded(true);
      setAdvanceOrders(
        advanceData.map((a) => ({
          ...a,
          subtotal: Number(a.subtotal) || 0,
          total_amount: Number(a.total_amount) || 0,
          deposit_amount: Number(a.deposit_amount) || 0,
          items: a.items.map((i) => ({
            ...i,
            snapshot_price: Number(i.snapshot_price) || 0,
            quantity: Number(i.quantity) || 0,
          })),
        })),
      );
      setCatalog(productsData.map(productToCatalogItem));
      setExpenses(
        expensesData.map((e) => ({ ...e, amount: Number(e.amount) || 0 })),
      );

      setOrders(
        ordersData.map((o) => {
          return {
            id: o.id,
            customerName: o.customer_name || "Guest",
            customerPhone: o.customer_phone,
            customerAddress: o.customer_address || null,
            source: o.source,
            isGst: Boolean(o.is_gst),
            items: o.items.map((i) => ({
              id: i.id,
              name: i.snapshot_name,
              desc: i.snapshot_name === "Custom Item" ? "Custom" : "",
              price: Number(i.snapshot_price) || 0,
              qty: Number(i.quantity) || 0,
            })),
            subtotal: Number(o.subtotal) || 0,
            discount: Number(o.discount_amount) || 0,
            discountType: o.discount_type,
            discountValue: o.discount_value
              ? Number(o.discount_value)
              : undefined,
            gstPercentage: Number(o.gst_percentage) || 0,
            gstAmount: Number(o.gst_amount) || 0,
            deliveryFee: Number(o.delivery_fee) || 0,
            grandTotal: Number(o.grand_total) || 0,
            cashReceived: Number(o.cash_received) || 0,
            splitCash: Number((o as { split_cash?: number }).split_cash) || 0,
            splitGpay: Number((o as { split_gpay?: number }).split_gpay) || 0,
            splitCard: Number((o as { split_card?: number }).split_card) || 0,
            paymentMode: (POS_PAYMENT_MODES as readonly string[]).includes(
              String(o.payment_mode),
            )
              ? (o.payment_mode as OrderPaymentMode)
              : "CASH",
            date: o.bill_date,
            createdAt: o.created_at,
            status: o.status === "COMPLETED" ? "Completed" : "Pending",
            prevBalance: o.prev_balance || [],
            creditDueDate: o.credit_due_date ?? null,
            creditPaidAt: o.credit_paid_at ? String(o.credit_paid_at) : null,
          };
        }),
      );
    } catch (err) {
      console.error("Error refreshing data:", err);
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    // Shop settings arrive with the rest of the POS data in one request; a
    // separate settings call would queue ahead of it (actions run one at a time).
    fetchData();
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setIsSidebarOpen(false);
    }
  }, []);

  // Modal State
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [showCatalogModal, setShowCatalogModal] = useState(false);
  const [editingCatalogId, setEditingCatalogId] = useState<string | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<CompletedOrder | null>(
    null,
  );
  const [newCatName, setNewCatName] = useState("");
  const [newCatDesc, setNewCatDesc] = useState("");
  const [newCatPrice, setNewCatPrice] = useState<number | "">("");
  const [isSavingCatalog, setIsSavingCatalog] = useState<boolean>(false); // guards Save Product against double-clicks

  // Advance-order receipt modal (shown after creating an advance order)
  const [advanceReceipt, setAdvanceReceipt] = useState<{
    id: string;
    customerName: string;
    customerPhone: string;
    total: number;
    deposit: number;
    balance: number;
  } | null>(null);
  const [activeCatalogRowId, setActiveCatalogRowId] = useState<string | null>(
    null,
  );
  const [catalogSearch, setCatalogSearch] = useState("");
  const [catalogTargetRowId, setCatalogTargetRowId] = useState<string | null>(
    null,
  );

  // Order search/filters state
  const [orderSearchId, setOrderSearchId] = useState("");
  const [orderSearchName, setOrderSearchName] = useState("");
  const [orderSearchPhone, setOrderSearchPhone] = useState("");
  const [orderFilterSource, setOrderFilterSource] = useState("ALL");
  const [orderFilterStatus, setOrderFilterStatus] = useState("ALL");
  const [orderFilterGst, setOrderFilterGst] = useState<"ALL" | "GST" | "NONGST">("ALL");
  const [historyPeriod, setHistoryPeriod] = useState<
    "all" | "today" | "week" | "month" | "year" | "custom"
  >("all");
  const [historyStartDate, setHistoryStartDate] = useState<string>(
    istDate(),
  );
  const [historyEndDate, setHistoryEndDate] = useState<string>(
    istDate(),
  );

  const [advPeriod, setAdvPeriod] = useState<
    "all" | "today" | "week" | "month" | "year" | "custom"
  >("all");
  const [advStartDate, setAdvStartDate] = useState<string>(
    istDate(),
  );
  const [advEndDate, setAdvEndDate] = useState<string>(
    istDate(),
  );

  const [selectedCoupon, setSelectedCoupon] = useState<string>("none");
  const coupons = [
    { code: "none", label: "No Coupon", type: "fixed", value: 0 },
    {
      code: "WELCOME10",
      label: "WELCOME10 (10% Off)",
      type: "percent",
      value: 10,
    },
    {
      code: "SUPERPOS",
      label: "SUPERPOS (₹100 Off)",
      type: "fixed",
      value: 100,
    },
    {
      code: "FESTIVE15",
      label: "FESTIVE15 (15% Off)",
      type: "percent",
      value: 15,
    },
  ];

  const handleCouponChange = (code: string) => {
    setSelectedCoupon(code);
    const coupon = coupons.find((c) => c.code === code);
    if (coupon) {
      setDiscountType(coupon.type as "fixed" | "percent");
      setDiscountValue(coupon.value);
    }
  };

  const getCouponCodeForOrder = (order: CompletedOrder) => {
    if (order.discount === 0) return "NONE";
    const matched = coupons.find((c) => {
      if (c.code === "none") return false;
      if (order.discountType && order.discountValue) {
        const typeMatches =
          c.type === (order.discountType === "PERCENT" ? "percent" : "fixed");
        const valMatches = c.value === order.discountValue;
        return typeMatches && valMatches;
      }
      if (c.type === "fixed") {
        return c.value === order.discount;
      } else {
        const calculated = order.subtotal * (c.value / 100);
        return Math.abs(calculated - order.discount) < 2;
      }
    });
    return matched ? matched.code.toUpperCase() : "PROMO";
  };

  const addItem = () => {
    setItems([
      ...items,
      { id: Math.random().toString(), name: "", desc: "", price: 0, qty: 1 },
    ]);
  };

  const removeItem = (id: string) => {
    setItems(items.filter((item) => item.id !== id));
  };

  const updateItem = (id: string, field: keyof OrderItem, value: any) => {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item)),
    );
  };

  // Catalog popover: several products can be ticked, then added to the bill in one go.
  const [catalogPicks, setCatalogPicks] = useState<string[]>([]);
  const toggleCatalogPick = (id: string) =>
    setCatalogPicks((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  // One bill line per ticked product. Empty rows are filled first (starting with the one the
  // catalog was opened from); a product already on the bill just gets one more quantity.
  const addCatalogPicks = (rowId: string) => {
    const picked = catalogPicks
      .map((id) => catalog.find((c) => c.id === id))
      .filter((c): c is CatalogItem => !!c);
    setItems((prev) => {
      let next = [...prev];
      const isEmpty = (i: OrderItem) => !i.name.trim() && !Number(i.price);
      for (const c of picked) {
        const existing = next.findIndex((i) => i.name === c.name && Number(i.price) === Number(c.price ?? 0));
        if (existing >= 0) {
          next = next.map((i, idx) => (idx === existing ? { ...i, qty: (Number(i.qty) || 0) + 1 } : i));
          continue;
        }
        const line = { name: c.name, desc: c.desc || "", price: c.price ?? 0, qty: 1, offerPct: 0, originalPrice: undefined };
        const own = next.findIndex((i) => i.id === rowId && isEmpty(i));
        const slot = own >= 0 ? own : next.findIndex(isEmpty);
        if (slot >= 0) next = next.map((i, idx) => (idx === slot ? { ...i, ...line } : i));
        else next.push({ id: Math.random().toString(), ...line });
      }
      return next;
    });
    setCatalogPicks([]);
    setActiveCatalogRowId(null);
  };

  const handleQtyChange = (id: string, newQty: number) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const finalQty = Math.max(1, newQty);
        return { ...item, qty: finalQty };
      }),
    );
  };

  const clearOrder = () => {
    setItems([
      { id: Math.random().toString(), name: "", desc: "", price: 0, qty: 1 },
    ]);
  };

  const resetCatalogForm = () => {
    setNewCatName("");
    setNewCatDesc("");
    setNewCatPrice("");
  };

  const openEditCatalog = (catItem: CatalogItem) => {
    setEditingCatalogId(catItem.id);
    setNewCatName(catItem.name || "");
    setNewCatDesc(catItem.desc || "");
    setNewCatPrice(catItem.price ?? "");
    setCatalogTargetRowId(null);
    setShowCatalogModal(true);
  };

  const closeCatalogModal = () => {
    if (isSavingCatalog) return;
    resetCatalogForm();
    setEditingCatalogId(null);
    setCatalogTargetRowId(null);
    setShowCatalogModal(false);
  };

  const addToCatalog = async () => {
    const name = newCatName.trim();
    if (!name) {
      alert("Item name is required.");
      return;
    }
    const price = newCatPrice === "" ? 0 : Number(newCatPrice);
    if (!Number.isFinite(price) || price < 0) {
      alert("Enter a valid price, or leave it blank.");
      return;
    }
    if (price > 99999999.99) {
      alert("The price exceeds the maximum allowable system limit of ₹99,999,999.99.");
      return;
    }
    if (isSavingCatalog) return; // ignore double-clicks
    setIsSavingCatalog(true);
    const details = { name, description: newCatDesc.trim() || null, selling_price: price };
    try {
      if (editingCatalogId) {
        const saved = await editProduct(editingCatalogId, details);
        if (!saved) {
          alert("This item was not found. It may have been deleted. Refresh and try again.");
          return;
        }
        const item = productToCatalogItem(saved);
        setCatalog((prev) => prev.map((c) => (c.id === editingCatalogId ? item : c)));
      } else {
        const created = await createProduct(details);
        const item = productToCatalogItem(created);
        setCatalog((prev) => [...prev, item].sort((a, b) => a.name.localeCompare(b.name)));
        if (catalogTargetRowId) applyCatalogItem(catalogTargetRowId, item, updateItem);
      }
      resetCatalogForm();
      setEditingCatalogId(null);
      setCatalogTargetRowId(null);
      setShowCatalogModal(false);
    } catch (err) {
      console.error("Failed to save catalogue item:", err);
      alert("Could not save this item to the database. Please check your connection and try again.");
    } finally {
      setIsSavingCatalog(false);
    }
  };

  const deleteFromCatalog = async (id: string) => {
    // Drop it from the screen only once the database delete has succeeded.
    try {
      await removeProduct(id);
      setCatalog((prev) => prev.filter((c) => c.id !== id));
    } catch (err) {
      console.error("Failed to delete catalogue item:", err);
      alert("Could not delete this item. Please try again.");
    }
  };

  // Product prices are GST-exclusive. GST is charged on the discounted subtotal
  // (the taxable value) and added on top of it in the grand total.
  const subtotal = items.reduce((acc, item) => acc + item.price * item.qty, 0);
  const calculatedDiscount =
    discountType === "percent"
      ? subtotal * (discountValue / 100)
      : discountValue;
  const taxableValue = Math.max(0, subtotal - calculatedDiscount);
  const gstAmount =
    applyGST && gstPercentage > 0 ? taxableValue * (gstPercentage / 100) : 0;
  const grandTotal = taxableValue + gstAmount + deliveryFee;

  // What this mobile number still owes: open advance orders and unpaid credit
  // bills. Every one is printed on the bill; the ticked ones are paid now.
  const [paidDues, setPaidDues] = useState<string[]>([]);
  const customerDues =
    customerPhone.length === 10
      ? [
          ...advanceOrders
            .filter((a) => (a.status === "PENDING" || a.status === "READY") && a.customer_phone === customerPhone)
            .map((a) => ({
              id: a.id,
              amount: Math.round((Number(a.total_amount) - Number(a.deposit_amount)) * 100) / 100,
              kind: "Advance",
            })),
          ...unpaidCredits
            .filter((o) => o.customerPhone === customerPhone)
            .map((o) => ({ id: o.id, amount: o.grandTotal, kind: "Credit bill" })),
        ].filter((d) => d.amount > 0)
      : [];
  const includedDues = customerDues.filter((d) => paidDues.includes(d.id));
  const carriedDues = customerDues.filter((d) => !paidDues.includes(d.id));
  const duesTotal = includedDues.reduce((acc, d) => acc + d.amount, 0);
  const carriedTotal = carriedDues.reduce((acc, d) => acc + d.amount, 0);
  const totalPayable = grandTotal + duesTotal;

  // GST % to pre-fill when a GST invoice is switched on (still editable).
  const suggestGstRate = (): number => gstPercentage || defaultGstPct;

  // Toggle between a GST invoice and a non-GST bill.
  const setGstBill = (on: boolean) => {
    setApplyGST(on);
    if (on) {
      setGstPercentage(suggestGstRate());
    }
  };

  // ─────────────────────────────────────────
  // ADVANCE ORDERS — deposit-only holds
  // ─────────────────────────────────────────

  const openAdvanceSaveModal = () => {
    if (!customerPhone || customerPhone.length !== 10) {
      alert("Please enter a valid 10-digit mobile contact number before saving an advance order.");
      return;
    }
    const hasInvalidItem = items.some(
      (i) => !i.name || i.name.trim() === "" || i.price === undefined || i.price <= 0,
    );
    if (hasInvalidItem || items.length === 0) {
      alert("Please ensure all items have a valid name and price greater than 0 before saving an advance order.");
      return;
    }
    setAdvDeposit("");
    setAdvDeliveryDate("");
    setAdvNotes("");
    setAdvDepositPaymentMode(paymentMode === "SPLIT" || paymentMode === "CREDIT" ? "CASH" : paymentMode);
    setShowAdvanceSaveModal(true);
  };

  const saveAdvanceOrder = async () => {
    if (isSavingAdvance) return;
    const deposit = Number(advDeposit) || 0;
    if (deposit <= 0) {
      alert("Deposit amount must be greater than 0.");
      return;
    }
    if (deposit > grandTotal) {
      alert("Deposit cannot exceed the grand total. Use 'Complete Sale' for full payment.");
      return;
    }

    if (applyGST && askGstin && customerGstin && !GSTIN_RE.test(customerGstin)) {
      alert("Customer GSTIN must be 15 characters, or leave it blank.");
      return;
    }

    setIsSavingAdvance(true);
    try {
      const { advanceOrderId: advId } = await createAdvanceOrder({
        customerGstin: applyGST && askGstin ? customerGstin || null : null,
        customerBusiness: applyGST && askGstin ? customerBusiness.trim() || null : null,
        customerBank: askBank && Object.values(customerBank).some((v) => v.trim()) ? customerBank : null,
        customerName: customerName || "Guest",
        customerPhone,
        customerAddress: customerAddress || null,
        subtotal,
        totalAmount: grandTotal,
        depositAmount: deposit,
        depositPaymentMode: advDepositPaymentMode,
        deliveryDate: advDeliveryDate || null,
        notes: advNotes.trim() || null,
        // Bill-level charges, so the receipt and the final invoice keep them.
        discountType: discountType === "percent" ? "PERCENT" : "FIXED",
        discountValue: Number(discountValue) || 0,
        discountAmount: calculatedDiscount,
        deliveryFee: Number(deliveryFee) || 0,
        isGst: applyGST,
        gstPercentage: applyGST ? gstPercentage : 0,
        gstAmount,
        items: items.map((i) => ({
          snapshot_name: i.name,
          snapshot_desc: i.desc || null,
          snapshot_price: i.price,
          quantity: i.qty,
        })),
      });

      // Capture receipt details before clearing the form.
      const receiptCustomerName = customerName || "Guest";
      const receiptCustomerPhone = customerPhone;

      // Reset billing form.
      setItems([{ id: "1", name: "", desc: "", price: 0, qty: 1 }]);
      setCustomerName("");
      setCustomerPhone("");
      setCustomerAddress("");
      setCustomerGstin("");
      setCustomerBusiness("");
      setCustomerBank({ name: "", account: "", ifsc: "", branch: "" });
      setDiscountValue(0);
      setDeliveryFee(0);
      setApplyGST(false);
      setGstPercentage(defaultGstPct);
      setCashReceived(0);
      setSplitCash(0);
      setSplitGpay(0);
      setSplitCard(0);
      setSplitMethods(["CASH", "GPAY"]);
      setShowAdvanceSaveModal(false);
      await fetchData();

      // Show a shareable receipt modal (Print / WhatsApp / New Sale).
      setAdvanceReceipt({
        id: advId,
        customerName: receiptCustomerName,
        customerPhone: receiptCustomerPhone,
        total: grandTotal,
        deposit,
        balance: Math.max(0, grandTotal - deposit),
      });
    } catch (err) {
      console.error("Failed to save advance order:", err);
      alert("Could not save the advance order. Please try again.");
    } finally {
      setIsSavingAdvance(false);
    }
  };

  const openReceiveBalance = (adv: AdvanceOrderWithRelations) => {
    setSelectedAdvance(adv);
    setAdvanceViewMode("receive");
    setReceiveDiscountType("FIXED");
    setReceiveDiscountValue("");
    setReceivePaymentMode("CASH");
    setReceiveIsGst(false);
    setReceiveGstPct(defaultGstPct);
  };

  const openAdvanceView = (adv: AdvanceOrderWithRelations) => {
    setSelectedAdvance(adv);
    setAdvanceViewMode("view");
  };

  const closeAdvanceDialog = () => {
    setSelectedAdvance(null);
    setAdvanceViewMode(null);
  };

  const balanceRemaining = (adv: AdvanceOrderWithRelations) =>
    Math.max(0, Number(adv.total_amount) - Number(adv.deposit_amount));

  const receiveBalanceDiscountAmount = (() => {
    if (!selectedAdvance) return 0;
    const base = balanceRemaining(selectedAdvance);
    const val = Number(receiveDiscountValue) || 0;
    return receiveDiscountType === "PERCENT" ? base * (val / 100) : val;
  })();

  const receiveBalanceFinalAmount = (() => {
    if (!selectedAdvance) return 0;
    return Math.max(0, balanceRemaining(selectedAdvance) - receiveBalanceDiscountAmount);
  })();

  const confirmReceiveBalance = async () => {
    if (!selectedAdvance || isFinalizing) return;
    if (receiveBalanceDiscountAmount > balanceRemaining(selectedAdvance)) {
      alert("Discount cannot exceed the remaining balance.");
      return;
    }
    setIsFinalizing(true);
    try {
      const invoiceId = `INV-${new Date().getFullYear()}-${Math.random().toString(36).substr(2, 5).toUpperCase()}`;
      const { orderId: finalInvoiceId } = await finalizeAdvanceOrder({
        advanceOrderId: selectedAdvance.id,
        invoiceId,
        isGst: receiveIsGst,
        gstPercentage: receiveIsGst ? receiveGstPct : 0,
        discountType: receiveDiscountType,
        discountValue: Number(receiveDiscountValue) || 0,
        discountAmount: receiveBalanceDiscountAmount,
        deliveryFee: 0,
        paymentMode: receivePaymentMode,
        billDate: new Date().toISOString(),
      });
      closeAdvanceDialog();
      await fetchData();

      // Open the shared completion modal (Print / WhatsApp / New Sale) for the new invoice.
      try {
        const created = await fetchOrderById(finalInvoiceId);
        if (created) {
          setCompletedBillData({
            id: created.id,
            customerName: created.customer_name || "Guest",
            customerPhone: created.customer_phone,
            customerAddress: created.customer_address || null,
            source: created.source,
            isGst: Boolean(created.is_gst),
            items: created.items.map((i, idx) => ({
              id: i.id || `oi-${created.id}-${idx}`,
              name: i.snapshot_name,
              desc: "",
              price: Number(i.snapshot_price) || 0,
              qty: Number(i.quantity) || 0,
            })),
            subtotal: Number(created.subtotal) || 0,
            discount: Number(created.discount_amount) || 0,
            discountType: created.discount_type,
            discountValue: created.discount_value
              ? Number(created.discount_value)
              : undefined,
            gstPercentage: Number(created.gst_percentage) || 0,
            gstAmount: Number(created.gst_amount) || 0,
            deliveryFee: Number(created.delivery_fee) || 0,
            grandTotal: Number(created.grand_total) || 0,
            cashReceived: Number(created.cash_received) || 0,
            splitCash: Number((created as { split_cash?: number }).split_cash) || 0,
            splitGpay: Number((created as { split_gpay?: number }).split_gpay) || 0,
            splitCard: Number((created as { split_card?: number }).split_card) || 0,
            paymentMode: (POS_PAYMENT_MODES as readonly string[]).includes(
              String(created.payment_mode),
            )
              ? (created.payment_mode as OrderPaymentMode)
              : "CASH",
            date: created.bill_date,
            createdAt: created.created_at,
            status: "Completed",
          });
        }
      } catch (mapErr) {
        console.error("Could not open completion modal:", mapErr);
      }
    } catch (err) {
      console.error("Failed to finalize advance order:", err);
      alert("Could not finalize the advance order. Please try again.");
    } finally {
      setIsFinalizing(false);
    }
  };

  const doCancelAdvance = async (adv: AdvanceOrderWithRelations) => {
    if (!confirm(`Cancel advance order ${adv.id}? The deposit is treated as forfeit/refunded outside the system.`)) return;
    try {
      await cancelAdvanceOrder(adv.id);
      await fetchData();
    } catch (err) {
      console.error("Cancel failed:", err);
      alert("Could not cancel the advance order.");
    }
  };

  const doDeleteAdvance = async (adv: AdvanceOrderWithRelations) => {
    if (!confirm(`Permanently delete advance order ${adv.id}? This cannot be undone.`)) return;
    try {
      await removeAdvanceOrder(adv.id);
      await fetchData();
    } catch (err) {
      console.error("Delete failed:", err);
      alert("Could not delete the advance order.");
    }
  };

  // Status / delivery changes from the Advance Orders table.
  const updateAdvance = async (adv: AdvanceOrderWithRelations, fn: () => Promise<void>) => {
    setAdvBusyId(adv.id);
    try {
      await fn();
      await fetchData();
    } catch (err) {
      console.error("Advance order update failed:", err);
      alert("Could not update the advance order.");
    } finally {
      setAdvBusyId(null);
    }
  };

  const changeAdvanceStatus = (adv: AdvanceOrderWithRelations, next: string) => {
    if (next === adv.status) return;
    if (next === "PENDING" || next === "READY") {
      updateAdvance(adv, () => setAdvanceOrderStatus(adv.id, next));
    } else if (next === "COMPLETED") {
      openReceiveBalance(adv);
    } else if (next === "CANCELLED") {
      doCancelAdvance(adv);
    }
  };

  const exportAdvanceCSV = (rows: AdvanceOrderWithRelations[]) => {
    const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const lines = [
      ["Deposit ID", "Date", "Time", "Customer Name", "Mobile Number", "Total", "Paid", "Balance", "Due Date", "Status", "Invoice"],
      ...rows.map((a) => {
        const d = new Date(a.created_at);
        const open = a.status === "PENDING" || a.status === "READY";
        return [
          a.id,
          d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }),
          d.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }),
          a.customer_name,
          a.customer_phone,
          Number(a.total_amount),
          Number(a.deposit_amount),
          open ? balanceRemaining(a) : 0,
          a.delivery_date ?? "",
          a.status,
          a.finalized_order_id ?? "",
        ];
      }),
    ];
    const blob = new Blob([lines.map((r) => r.map(cell).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `advance-orders-${new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const toggleAdvanceReady = async (adv: AdvanceOrderWithRelations) => {
    const next: AdvanceOrderStatus = adv.status === "READY" ? "PENDING" : "READY";
    try {
      await setAdvanceOrderStatus(adv.id, next);
      await fetchData();
    } catch (err) {
      console.error("Status update failed:", err);
    }
  };

  // Completes and saves the sale to the database. Returns the created order
  // (or null if validation/creation failed). WhatsApp sharing is a separate,
  // Completes and saves the sale to the database with instant optimistic updates.
  const completeSale = async (): Promise<CompletedOrder | null> => {
    if (isSubmittingOrder) return null;

    if (!customerPhone || customerPhone.length !== 10) {
      alert(
        "Please enter a valid 10-digit mobile contact number to complete the sale.",
      );
      return null;
    }

    // Strict validation: every single row must have a name and a price > 0
    const hasInvalidItem = items.some(
      (i) =>
        !i.name ||
        i.name.trim() === "" ||
        i.price === undefined ||
        i.price <= 0,
    );

    if (hasInvalidItem || items.length === 0) {
      alert(
        "Please ensure all items have a valid name and a price greater than 0. Remove any empty rows before proceeding.",
      );
      return null;
    }
    const itemsToSave = items;

    // Recalculate values locally to avoid React state lag issues
    const localSubtotal = itemsToSave.reduce(
      (acc, item) => acc + item.price * item.qty,
      0,
    );
    const localCalculatedDiscount =
      discountType === "percent"
        ? localSubtotal * (discountValue / 100)
        : discountValue;
    // Prices are GST-exclusive: GST is added on top of the discounted subtotal.
    const localTaxableValue = Math.max(0, localSubtotal - localCalculatedDiscount);
    const localGstAmount =
      applyGST && gstPercentage > 0
        ? localTaxableValue * (gstPercentage / 100)
        : 0;
    const localGrandTotal = localTaxableValue + localGstAmount + deliveryFee;

    // Validate totals against PostgreSQL numeric(10,2) overflow limit (99,999,999.99)
    const MAX_LIMIT = 99999999.99;
    if (
      localSubtotal > MAX_LIMIT ||
      localGrandTotal > MAX_LIMIT ||
      cashReceived > MAX_LIMIT ||
      deliveryFee > MAX_LIMIT
    ) {
      alert(
        "The order totals exceed the maximum allowable system limit of ₹99,999,999.99. Please adjust the item prices, delivery fee, or cash received.",
      );
      return null;
    }

    // Validate individual item prices
    const hasTooExpensiveItem = itemsToSave.some(
      (i) => i.price > MAX_LIMIT || i.price * i.qty > MAX_LIMIT,
    );
    if (hasTooExpensiveItem) {
      alert(
        "One or more item prices exceed the maximum system limit of ₹99,999,999.99. Please correct the item prices.",
      );
      return null;
    }

    const currentTimeStr = new Date().toTimeString().split(" ")[0];
    let orderTimestamp = new Date().toISOString();
    if (customOrderDate) {
      const parsedDate = new Date(`${customOrderDate}T${currentTimeStr}`);
      if (!isNaN(parsedDate.getTime())) {
        orderTimestamp = parsedDate.toISOString();
      }
    }

    // Resolve the amount tendered and the split breakdown per payment mode.
    let receivedAmount = cashReceived;
    let splitCashVal = 0;
    let splitGpayVal = 0;
    let splitCardVal = 0;
    if (paymentMode === "SPLIT") {
      // Only the methods picked for this split count; hidden boxes are ignored.
      splitCashVal = splitMethods.includes("CASH") ? Number(splitCash) || 0 : 0;
      splitGpayVal = splitMethods.includes("GPAY") ? Number(splitGpay) || 0 : 0;
      splitCardVal = splitMethods.includes("CARD") ? Number(splitCard) || 0 : 0;
      const partsPaid = [splitCashVal, splitGpayVal, splitCardVal].filter((v) => v > 0).length;
      if (partsPaid < 2) {
        alert(
          "A split payment needs amounts for at least two methods. For a single method, choose Cash, QR / GPay or Card instead.",
        );
        return null;
      }
      receivedAmount = splitCashVal + splitGpayVal + splitCardVal;
    } else if (paymentMode === "GPAY" || paymentMode === "CARD") {
      // QR and card are exact digital transfers — no change to return.
      receivedAmount = cashReceived > 0 ? cashReceived : localGrandTotal + duesTotal;
    }

    if (paymentMode === "CREDIT") {
      if (!creditDueDate) {
        alert("Please select a payment due date for this credit sale.");
        return null;
      }
      if (includedDues.length > 0) {
        alert("A previous balance cannot be collected on a credit sale. Untick it, or choose another payment option.");
        return null;
      }
      receivedAmount = 0;
      splitCashVal = splitGpayVal = splitCardVal = 0;
    }

    // Money received covers any older balance first; the rest is for this bill.
    const settle: { advanceOrderId: string; paymentMode: OrderPaymentMode }[] = [];
    if (includedDues.length > 0) {
      if (paymentMode === "CASH" && receivedAmount <= 0) receivedAmount = localGrandTotal + duesTotal;
      if (receivedAmount < duesTotal - 0.009) {
        alert(
          `The amount received is less than the previous balance of ₹${duesTotal.toLocaleString("en-IN")}. Collect it, or untick it to leave it due.`,
        );
        return null;
      }
      const parts = { CASH: splitCashVal, GPAY: splitGpayVal, CARD: splitCardVal };
      for (const due of includedDues) {
        if (paymentMode !== "SPLIT") {
          settle.push({ advanceOrderId: due.id, paymentMode });
          continue;
        }
        // Each older balance is recorded under one method.
        const method = SPLIT_METHODS.find((m) => parts[m] >= due.amount - 0.009);
        if (!method) {
          alert(
            `For a split payment, one method must cover the previous balance of ₹${due.amount.toLocaleString("en-IN")} (${due.id}).`,
          );
          return null;
        }
        parts[method] = Math.max(0, Math.round((parts[method] - due.amount) * 100) / 100);
        settle.push({ advanceOrderId: due.id, paymentMode: method });
      }
      splitCashVal = parts.CASH;
      splitGpayVal = parts.GPAY;
      splitCardVal = parts.CARD;
      receivedAmount = Math.max(0, Math.round((receivedAmount - duesTotal) * 100) / 100);
    }

    if (applyGST && askGstin && customerGstin && !GSTIN_RE.test(customerGstin)) {
      alert("Customer GSTIN must be 15 characters, or leave it blank.");
      return null;
    }

    setIsSubmittingOrder(true);

    try {
      const { orderId: newOrderId, prevBalance, failed } = await submitOrder({
        settle,
        carry: carriedDues.map((d) => d.id),
        orderId: `INV-${new Date().getFullYear()}-${Math.random().toString(36).substr(2, 5).toUpperCase()}`,
        customerName: customerName || "Guest",
        customerPhone: customerPhone,
        customerAddress: customerAddress || null,
        customerGstin: applyGST && askGstin ? customerGstin || null : null,
        customerBusiness: applyGST && askGstin ? customerBusiness.trim() || null : null,
        customerBank: askBank && Object.values(customerBank).some((v) => v.trim()) ? customerBank : null,
        source: isOnline ? "ONLINE" : "OFFLINE",
        isGst: applyGST,
        billDate: orderTimestamp,
        items: itemsToSave.map((i) => ({
          id: i.id,
          name: i.name,
          desc: i.desc,
          price: i.price,
          qty: i.qty,
          offerPct: i.offerPct ?? 0,
          originalPrice: (i.offerPct ?? 0) > 0 ? i.originalPrice ?? null : null,
        })),
        discountType: discountType === "percent" ? "PERCENT" : "FIXED",
        discountValue: discountValue,
        discountAmount: localCalculatedDiscount,
        gstPercentage: applyGST ? gstPercentage : 0,
        gstAmount: localGstAmount,
        deliveryFee: deliveryFee,
        grandTotal: localGrandTotal,
        cashReceived: receivedAmount,
        splitCash: splitCashVal,
        splitGpay: splitGpayVal,
        splitCard: splitCardVal,
        paymentMode: paymentMode,
        creditDueDate: paymentMode === "CREDIT" ? creditDueDate : null,
      });

      // Construct mappedOrder directly in memory to respond with ZERO blocking delay
      const mappedOrder: CompletedOrder = {
        id: newOrderId,
        customerName: customerName.trim() || "Guest",
        customerPhone: customerPhone,
        customerAddress: customerAddress.trim() || null,
        source: isOnline ? "ONLINE" : "OFFLINE",
        isGst: Boolean(applyGST),
        items: itemsToSave.map((i, idx) => ({
          id: `oi-${newOrderId}-${idx}`,
          name: i.name,
          desc: i.name === "Custom Item" ? "Custom" : (i.desc || ""),
          price: Number(i.price) || 0,
          qty: Number(i.qty) || 0,
          offerPct: i.offerPct ?? 0,
          originalPrice: i.originalPrice,
        })),
        subtotal: Number(localSubtotal) || 0,
        discount: Number(localCalculatedDiscount) || 0,
        discountType: discountType === "percent" ? "PERCENT" : "FIXED",
        discountValue: discountValue ? Number(discountValue) : undefined,
        gstPercentage: applyGST ? Number(gstPercentage) : 0,
        gstAmount: Number(localGstAmount) || 0,
        deliveryFee: Number(deliveryFee) || 0,
        grandTotal: Number(localGrandTotal) || 0,
        cashReceived: Number(receivedAmount) || 0,
        splitCash: splitCashVal,
        splitGpay: splitGpayVal,
        splitCard: splitCardVal,
        paymentMode: paymentMode,
        date: orderTimestamp,
        createdAt: new Date().toISOString(),
        status: "Completed",
        prevBalance,
        creditDueDate: paymentMode === "CREDIT" ? creditDueDate : null,
        creditPaidAt: null,
      };

      // Instantly update orders history and open the completed receipt banner
      setOrders((prev) => [mappedOrder, ...prev]);
      setCompletedBillData(mappedOrder as any);

      // Reset Form immediately
      setCustomerName("");
      setCustomerPhone("");
      setCustomerAddress("");
      setCustomerGstin("");
      setCustomerBusiness("");
      setCustomerBank({ name: "", account: "", ifsc: "", branch: "" });
      setCustomOrderDate(istDate());
      setItems([{ id: "1", name: "", desc: "", price: 0, qty: 1 }]);
      setDiscountValue(0);
      setDeliveryFee(0);
      setCashReceived(0);
      setSplitCash(0);
      setSplitGpay(0);
      setSplitCard(0);
      setSplitMethods(["CASH", "GPAY"]);
      setPaymentMode("CASH");
      setApplyGST(false);
      setGstPercentage(defaultGstPct);
      setPaidDues([]);
      setCreditDueDate("");

      if (settle.length > 0 || carriedDues.length > 0) fetchData();
      if (failed.length > 0) {
        alert(
          `The bill is saved, but the balance for ${failed.join(", ")} was not recorded. Collect it from Advance Orders or Outstanding Credits.`,
        );
      }
      return mappedOrder;
    } catch (err: any) {
      console.error("Failed to complete sale:", err);
      alert("An error occurred while saving the sale. Please try again.");
      return null;
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  // Completes the sale first, then shares the saved bill over WhatsApp.
  const handleCompleteAndSendWhatsApp = async () => {
    if (!customerPhone || customerPhone.length !== 10) {
      alert(
        "Please enter a valid 10-digit mobile contact number to send bill via WhatsApp.",
      );
      return;
    }

    // Pre-open blank tab on desktop to prevent popup blocker from blocking WhatsApp after async await
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    let popupWindow: Window | null = null;
    if (!isMobile) {
      popupWindow = window.open("about:blank", "_blank");
    }

    try {
      const order = await completeSale();
      if (order) {
        resendWhatsApp(order, popupWindow);
      } else if (popupWindow) {
        popupWindow.close();
      }
    } catch (err) {
      if (popupWindow) popupWindow.close();
      console.error(err);
    }
  };

  const resendWhatsApp = (
    order: CompletedOrder,
    existingWindow?: Window | null,
  ) => {
    if (!order.customerPhone || order.customerPhone.length < 10) {
      alert("Invalid customer phone number for this order.");
      if (existingWindow) existingWindow.close();
      return;
    }
    const domain = window.location.origin;
    const invoiceUrl = `${domain}/invoice/${order.id}`;
    const shopEmoji = String.fromCodePoint(0x2728);
    const checkEmoji = String.fromCodePoint(0x2705);
    const moneyEmoji = String.fromCodePoint(0x1f4b0);
    const receiptEmoji = String.fromCodePoint(0x1f4e6);
    let message = `${shopEmoji} *${shopSettings.shop_name}* ${shopEmoji}\n\n`;
    message += `${checkEmoji} Here are your ${order.isGst ? "GST invoice" : "bill"} details!\n\n`;

    const offerSavings = order.items.reduce(
      (sum, i) =>
        (i.offerPct ?? 0) > 0 && i.originalPrice
          ? sum + (i.originalPrice - i.price) * i.qty
          : sum,
      0,
    );
    if (offerSavings > 0.009) {
      message += `Offer items:\n`;
      for (const i of order.items) {
        if ((i.offerPct ?? 0) > 0 && i.originalPrice) {
          message += `• ${i.name}: ₹${i.originalPrice.toLocaleString("en-IN")} → ₹${i.price.toLocaleString("en-IN")} (${i.offerPct}% off)\n`;
        }
      }
      message += `You saved ₹${offerSavings.toLocaleString(undefined, { minimumFractionDigits: 2 })} on offers!\n\n`;
    }
    message += `Subtotal: ₹${order.subtotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}\n`;
    if (order.discount > 0) {
      message += `Discount Applied: -₹${order.discount.toLocaleString(undefined, { minimumFractionDigits: 2 })}\n`;
    }

    // GST is added on top of the discounted subtotal.
    const gstOnBill = Number(order.gstAmount) || 0;
    if (order.isGst && gstOnBill > 0.1) {
      const halfPct = (Number(order.gstPercentage) || 0) / 2;
      const cgst = Math.round((gstOnBill / 2) * 100) / 100;
      const sgst = Math.round((gstOnBill - cgst) * 100) / 100;
      const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2 });
      message += `CGST${halfPct ? ` (${halfPct}%)` : ""}: +₹${money(cgst)}\n`;
      message += `SGST${halfPct ? ` (${halfPct}%)` : ""}: +₹${money(sgst)}\n`;
    }

    if (order.deliveryFee > 0) {
      message += `Delivery Fee: ₹${order.deliveryFee.toLocaleString(undefined, { minimumFractionDigits: 2 })}\n`;
    }

    message += `\n${moneyEmoji} *Total Amount: ₹${order.grandTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}*\n`;
    if (order.prevBalance?.length) {
      const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2 });
      for (const d of order.prevBalance) {
        message += `Previous balance (${d.advanceId}): ₹${money(d.amount)}${d.paid === false ? " - DUE" : " - paid"}\n`;
      }
      const stillDue = order.prevBalance.filter((d) => d.paid === false).reduce((a, d) => a + Number(d.amount), 0);
      message += `*Total Collected: ₹${money(order.grandTotal + prevBalanceTotal(order.prevBalance))}*\n`;
      if (stillDue > 0) message += `*Balance Still Due: ₹${money(stillDue)}*\n`;
    }
    message += `Payment: ${paymentSummary(order)}\n`;
    if (isUnpaidCredit(order)) {
      message += `*Balance Due: ₹${order.grandTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}*\nDue by: ${new Date(order.creditDueDate as string).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}\n`;
    }
    message += "\n";
    message += `${receiptEmoji} View and download your detailed digital receipt here:\n${invoiceUrl}`;
    const encodedMessage = encodeURIComponent(message);
    const cleanPhone = order.customerPhone.replace(/\D/g, "").slice(-10);
    const whatsappUrl = `https://api.whatsapp.com/send?phone=91${cleanPhone}&text=${encodedMessage}`;
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    if (existingWindow && !isMobile) {
      existingWindow.location.href = whatsappUrl;
    } else if (isMobile) {
      window.location.href = whatsappUrl;
    } else {
      window.open(whatsappUrl, "_blank");
    }
  };

  // Opens the Print Settings Modal for advance receipts
  const printAdvanceReceipt = (advId: string) => {
    setPrintModalData({ id: advId, type: "advance" });
  };

  // Shares the advance-order receipt link over WhatsApp.
  const shareAdvanceReceiptWhatsApp = (receipt: {
    id: string;
    customerName: string;
    customerPhone: string;
    total: number;
    deposit: number;
    balance: number;
  }) => {
    if (typeof window === "undefined") return;
    const domain = window.location.origin;
    const receiptUrl = `${domain}/advance/${receipt.id}`;
    const fmt = (n: number) =>
      n.toLocaleString(undefined, { minimumFractionDigits: 2 });
    const shopEmoji = String.fromCodePoint(0x2728);
    const receiptEmoji = String.fromCodePoint(0x1f4e6);
    let message = `${shopEmoji} *${shopSettings.shop_name}* ${shopEmoji}\n\n`;
    message += `Advance order confirmed!\n\n`;
    message += `Order Total: ₹${fmt(receipt.total)}\n`;
    message += `Deposit Paid: ₹${fmt(receipt.deposit)}\n`;
    message += `Balance Due: ₹${fmt(receipt.balance)}\n\n`;
    message += `${receiptEmoji} View your advance receipt here:\n${receiptUrl}`;
    const encoded = encodeURIComponent(message);
    const cleanPhone = (receipt.customerPhone || "").replace(/\D/g, "").slice(-10);
    const url = cleanPhone
      ? `https://api.whatsapp.com/send?phone=91${cleanPhone}&text=${encoded}`
      : `https://api.whatsapp.com/send?text=${encoded}`;
    window.open(url, "_blank");
  };

  const handleDeleteOrder = async (orderId: string) => {
    if (
      !window.confirm(
        "Are you sure you want to delete this invoice? This action cannot be undone.",
      )
    )
      return;
    await removeOrder(orderId);
    setOrders((prev) => prev.filter((o) => o.id !== orderId));
    if (selectedOrder?.id === orderId) setSelectedOrder(null);
    if (completedBillData?.id === orderId) setCompletedBillData(null);
    if (activeInvoiceId === orderId) setActiveInvoiceId(null);
  };

  // ── Expense tracker: handlers ──────────────────────────────────────
  const handleAddExpense = async () => {
    const amountNum =
      typeof expAmount === "number" ? expAmount : parseFloat(String(expAmount));
    const category = expCategoryValue.trim() || "General";
    if (!expTitle.trim()) {
      alert("Please enter what the expense was for.");
      return;
    }
    if (!amountNum || amountNum <= 0) {
      alert("Please enter a valid amount greater than 0.");
      return;
    }
    const payload = {
      title: expTitle.trim(),
      category,
      amount: amountNum,
      payment_mode: expPaymentMode,
      notes: expNotes.trim() || null,
      expense_date: expDate,
    };
    setIsSavingExpense(true);
    try {
      if (editingExpenseId) {
        const updated = await editExpense(editingExpenseId, payload);
        if (!updated) {
          alert("This expense no longer exists - it may have been deleted.");
          setExpenses((prev) => prev.filter((e) => e.id !== editingExpenseId));
        } else {
          setExpenses((prev) =>
            prev.map((e) =>
              e.id === editingExpenseId
                ? { ...updated, amount: Number(updated.amount) || 0 }
                : e,
            ),
          );
        }
        cancelEditExpense();
        return;
      }
      const created = await createExpense(payload);
      setExpenses((prev) => [
        { ...created, amount: Number(created.amount) || 0 },
        ...prev,
      ]);
      // Keep category / payment mode / date for fast repeat entry
      setExpTitle("");
      setExpAmount("");
      setExpNotes("");
    } catch (err) {
      console.error("Error adding expense:", err);
      alert("Could not save the expense. Please try again.");
    } finally {
      setIsSavingExpense(false);
    }
  };

  const startEditExpense = (e: Expense) => {
    setEditingExpenseId(e.id);
    setExpTitle(e.title);
    setExpAmount(Number(e.amount) || "");
    // Show the date as the user's local calendar day, matching the list.
    setExpDate(new Date(e.expense_date).toLocaleDateString("en-CA"));
    // Kept even if that category was since switched off or deleted.
    setExpCategory(e.category);
    setExpPaymentMode(e.payment_mode);
    setExpNotes(e.notes || "");
    document
      .getElementById("expense-form")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleAddExpenseCategory = async () => {
    if (isSavingExpenseCat) return;
    setIsSavingExpenseCat(true);
    setExpenseCatError(null);
    try {
      const result = await createExpenseCategory(newExpenseCatName);
      if (!result.ok) {
        setExpenseCatError(result.error);
        return;
      }
      setExpenseCategories((prev) =>
        [...prev, result.category].sort((a, b) => a.name.localeCompare(b.name)),
      );
      setNewExpenseCatName("");
    } catch (err) {
      console.error("Failed to add expense category:", err);
      setExpenseCatError("Could not add the category. Please try again.");
    } finally {
      setIsSavingExpenseCat(false);
    }
  };

  const toggleExpenseCategory = async (cat: ExpenseCategory) => {
    // Optimistic: flip now, put it back if the save fails.
    const flip = (active: boolean) =>
      setExpenseCategories((prev) =>
        prev.map((c) => (c.id === cat.id ? { ...c, is_active: active } : c)),
      );
    flip(!cat.is_active);
    try {
      if (!(await setExpenseCategoryActive(cat.id, !cat.is_active))) flip(cat.is_active);
    } catch (err) {
      console.error("Failed to update expense category:", err);
      flip(cat.is_active);
      alert("Could not update the category. Please try again.");
    }
  };

  const deleteExpenseCategory = async (cat: ExpenseCategory) => {
    if (
      !window.confirm(
        `Delete the category "${cat.name}"? Expenses already filed under it keep the name.`,
      )
    )
      return;
    try {
      await removeExpenseCategory(cat.id);
      setExpenseCategories((prev) => prev.filter((c) => c.id !== cat.id));
    } catch (err) {
      console.error("Failed to delete expense category:", err);
      alert("Could not delete the category. Please try again.");
    }
  };

  const cancelEditExpense = () => {
    setEditingExpenseId(null);
    setExpTitle("");
    setExpAmount("");
    setExpNotes("");
    setExpCategory("");
    setExpPaymentMode("CASH");
    setExpDate(new Date().toLocaleDateString("en-CA"));
  };

  const handleDeleteExpense = async (id: string) => {
    if (!window.confirm("Delete this expense? This cannot be undone.")) return;
    try {
      await removeExpense(id);
      setExpenses((prev) => prev.filter((e) => e.id !== id));
      if (editingExpenseId === id) cancelEditExpense();
    } catch (err) {
      console.error("Error deleting expense:", err);
      alert("Could not delete the expense.");
    }
  };

  // Expenses filtered for the Expenses tab (period + category + search)
  const expenseStats = React.useMemo(() => {
    const filtered = expenses.filter((e) => {
      if (
        !isDateInPeriod(
          e.expense_date,
          expensePeriod,
          expenseStartDate,
          expenseEndDate,
        )
      )
        return false;
      if (expenseCategoryFilter !== "ALL" && e.category !== expenseCategoryFilter)
        return false;
      if (expenseSearch) {
        const q = expenseSearch.toLowerCase();
        if (
          !e.title.toLowerCase().includes(q) &&
          !e.category.toLowerCase().includes(q) &&
          !(e.notes || "").toLowerCase().includes(q)
        )
          return false;
      }
      return true;
    });
    const sortedFiltered = [...filtered].sort((a, b) => {
      let comparison = 0;
      if (expenseSortField === "date") {
        comparison =
          new Date(a.expense_date).getTime() - new Date(b.expense_date).getTime();
      } else if (expenseSortField === "title") {
        comparison = (a.title || "").localeCompare(b.title || "");
      } else if (expenseSortField === "category") {
        comparison = (a.category || "").localeCompare(b.category || "");
      } else if (expenseSortField === "payment_mode") {
        comparison = (a.payment_mode || "").localeCompare(b.payment_mode || "");
      } else if (expenseSortField === "amount") {
        comparison = a.amount - b.amount;
      }
      return expenseSortOrder === "asc" ? comparison : -comparison;
    });

    const total = filtered.reduce((acc, e) => acc + e.amount, 0);
    const byCategory: Record<string, number> = {};
    filtered.forEach((e) => {
      byCategory[e.category] = (byCategory[e.category] || 0) + e.amount;
    });
    const categoryBreakdown = Object.entries(byCategory)
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount);
    const topCategory = categoryBreakdown[0]?.category || "None";
    const allCategories = Array.from(
      new Set(expenses.map((e) => e.category)),
    ).sort();
    return {
      filtered: sortedFiltered,
      total,
      categoryBreakdown,
      topCategory,
      count: filtered.length,
      allCategories,
    };
  }, [
    expenses,
    expensePeriod,
    expenseStartDate,
    expenseEndDate,
    expenseCategoryFilter,
    expenseSearch,
    expenseSortField,
    expenseSortOrder,
  ]);

  // Total expenses within the CURRENT analytics window (drives Net Profit on the dashboard)
  const analyticsExpensesTotal = React.useMemo(() => {
    return expenses
      .filter((e) =>
        isDateInPeriod(
          e.expense_date,
          analyticsPeriod,
          analyticsStartDate,
          analyticsEndDate,
        ),
      )
      .reduce((acc, e) => acc + e.amount, 0);
  }, [expenses, analyticsPeriod, analyticsStartDate, analyticsEndDate]);

  // Real-time analytics derived from orders with period filtering
  const {
    analyticsFilteredOrders,
    totalOrdersCount,
    totalRevenueAmount,
    gstRevenue,
    nonGstRevenue,
    gstOrdersCount,
    nonGstOrdersCount,
    avgOrderValue,
    onlineOrders,
    offlineOrders,
    onlineRevenue,
    offlineRevenue,
    topItems,
    currentWeekNumber,
    weekRevenue,
    maxWeekRevenue,
    monthRevenue,
    maxMonthRevenue,
    totalYearRevenue,
    avgMonthRevenue,
    todayOrders,
    todayRevenue,
    todayOrdersCount,
    todayOnlineOrdersCount,
    todayOfflineOrdersCount,
    todayOnlineRevenue,
    todayOfflineRevenue,
    todayItemsSold,
    todayTopItems,
    monthlyRevenue,
    totalItemsSold,
    topCategory,
    topProduct,
    dayNames,
    monthNames,
    itemSales,
    now,
  } = React.useMemo(() => {
    const now = new Date();

    // GST dashboard scope: "all" bills, GST invoices only, or non-GST bills only.
    const passesGst = (o: CompletedOrder) =>
      analyticsGstFilter === "all" ||
      (analyticsGstFilter === "gst" ? o.isGst : !o.isGst);

    const analyticsFilteredOrders = salesOrders.filter((o) => {
      if (!passesGst(o)) return false;
      if (
        analyticsSearchPhone &&
        !o.customerPhone.includes(analyticsSearchPhone)
      ) {
        return false;
      }
      const orderDate = new Date(o.date);
      if (analyticsPeriod === "today") {
        return (
          orderDate.getDate() === now.getDate() &&
          orderDate.getMonth() === now.getMonth() &&
          orderDate.getFullYear() === now.getFullYear()
        );
      }
      if (analyticsPeriod === "week") {
        const startOfWeek = new Date(now);
        const dayOfWeek = startOfWeek.getDay();
        const distToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
        startOfWeek.setDate(startOfWeek.getDate() + distToMonday); // Monday start of week
        startOfWeek.setHours(0, 0, 0, 0);
        return orderDate >= startOfWeek;
      }
      if (analyticsPeriod === "month") {
        return (
          orderDate.getMonth() === now.getMonth() &&
          orderDate.getFullYear() === now.getFullYear()
        );
      }
      if (analyticsPeriod === "year") {
        return orderDate.getFullYear() === now.getFullYear();
      }
      if (analyticsPeriod === "custom") {
        const orderTime = orderDate.getTime();
        const start = analyticsStartDate ? new Date(analyticsStartDate) : null;
        if (start) start.setHours(0, 0, 0, 0);
        const end = analyticsEndDate ? new Date(analyticsEndDate) : null;
        if (end) end.setHours(23, 59, 59, 999);

        if (start && end) {
          return orderTime >= start.getTime() && orderTime <= end.getTime();
        } else if (start) {
          return orderTime >= start.getTime();
        } else if (end) {
          return orderTime <= end.getTime();
        }
        return true;
      }
      return true; // "all"
    });

    const totalOrdersCount = analyticsFilteredOrders.length;
    const totalRevenueAmount = analyticsFilteredOrders.reduce(
      (acc, o) => acc + o.grandTotal,
      0,
    );
    const avgOrderValue =
      totalOrdersCount > 0 ? totalRevenueAmount / totalOrdersCount : 0;

    const gstOrders = analyticsFilteredOrders.filter((o) => o.isGst);
    const nonGstOrders = analyticsFilteredOrders.filter((o) => !o.isGst);
    const gstRevenue = gstOrders.reduce((acc, o) => acc + o.grandTotal, 0);
    const nonGstRevenue = nonGstOrders.reduce(
      (acc, o) => acc + o.grandTotal,
      0,
    );
    const gstOrdersCount = gstOrders.length;
    const nonGstOrdersCount = nonGstOrders.length;

    // Split channels
    const onlineOrders = analyticsFilteredOrders.filter(
      (o) => o.source === "ONLINE",
    ).length;
    const offlineOrders = analyticsFilteredOrders.filter(
      (o) => o.source === "OFFLINE",
    ).length;

    // Split revenues
    const onlineRevenue = analyticsFilteredOrders
      .filter((o) => o.source === "ONLINE")
      .reduce((acc, o) => acc + o.grandTotal, 0);
    const offlineRevenue = analyticsFilteredOrders
      .filter((o) => o.source === "OFFLINE")
      .reduce((acc, o) => acc + o.grandTotal, 0);

    // Top items by revenue in analyticsFilteredOrders
    const itemSales: Record<
      string,
      { name: string; revenue: number; qty: number }
    > = {};
    analyticsFilteredOrders.forEach((order) => {
      order.items.forEach((item) => {
        if (!item.name || item.name.startsWith("GST (")) return;
        if (!itemSales[item.name])
          itemSales[item.name] = { name: item.name, revenue: 0, qty: 0 };
        itemSales[item.name].revenue += item.price * item.qty;
        itemSales[item.name].qty += item.qty;
      });
    });
    const topItems = Object.values(itemSales)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    // Helper to get ISO week number of the year
    const getWeekOfYear = (d: Date) => {
      const target = new Date(d.valueOf());
      const dayNr = (d.getDay() + 6) % 7; // Monday = 0, Sunday = 6
      target.setDate(target.getDate() - dayNr + 3); // Nearest Thursday
      const firstThursday = target.valueOf();
      target.setMonth(0, 1);
      if (target.getDay() !== 4) {
        target.setMonth(0, 1 + ((4 - target.getDay() + 7) % 7));
      }
      return 1 + Math.ceil((firstThursday - target.valueOf()) / 604800000);
    };
    const currentWeekNumber = getWeekOfYear(now);

    // Revenue per day of current week (Mon–Sun) - CONSTANT (independent of analyticsPeriod filters)
    const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const weekRevenue = [0, 0, 0, 0, 0, 0, 0];

    // Find Monday to Sunday of current calendar week
    const currentDayOfWeek = now.getDay();
    const distToMon = currentDayOfWeek === 0 ? -6 : 1 - currentDayOfWeek;
    const mondayOfThisWeek = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + distToMon,
    );
    mondayOfThisWeek.setHours(0, 0, 0, 0);

    const sundayOfThisWeek = new Date(mondayOfThisWeek);
    sundayOfThisWeek.setDate(mondayOfThisWeek.getDate() + 6);
    sundayOfThisWeek.setHours(23, 59, 59, 999);

    salesOrders.forEach((order) => {
      if (!passesGst(order)) return;
      if (analyticsSearchPhone) {
        const q = analyticsSearchPhone.toLowerCase();
        const matchPhone = order.customerPhone.includes(q);
        const matchInvoice = order.id.toLowerCase().includes(q);
        if (!matchPhone && !matchInvoice) {
          return;
        }
      }
      const orderDate = new Date(order.date);
      const orderTime = orderDate.getTime();
      if (
        orderTime >= mondayOfThisWeek.getTime() &&
        orderTime <= sundayOfThisWeek.getTime()
      ) {
        const day = (orderDate.getDay() + 6) % 7;
        weekRevenue[day] += order.grandTotal;
      }
    });
    const maxWeekRevenue = Math.max(...weekRevenue, 1);

    // Revenue per month of current year - CONSTANT (independent of analyticsPeriod filters)
    const monthNames = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    const monthRevenue = Array(12).fill(0);
    salesOrders.forEach((order) => {
      if (!passesGst(order)) return;
      if (analyticsSearchPhone) {
        const q = analyticsSearchPhone.toLowerCase();
        const matchPhone = order.customerPhone.includes(q);
        const matchInvoice = order.id.toLowerCase().includes(q);
        if (!matchPhone && !matchInvoice) {
          return;
        }
      }
      const d = new Date(order.date);
      if (d.getFullYear() === now.getFullYear()) {
        monthRevenue[d.getMonth()] += order.grandTotal;
      }
    });
    const maxMonthRevenue = Math.max(...monthRevenue, 1);
    const totalYearRevenue = monthRevenue.reduce((a, b) => a + b, 0);
    const avgMonthRevenue = totalYearRevenue / 12;

    // New Detailed KPI Computations based on analyticsFilteredOrders
    const todayOrders = salesOrders.filter((o) => {
      if (!passesGst(o)) return false;
      if (analyticsSearchPhone) {
        const q = analyticsSearchPhone.toLowerCase();
        const matchPhone = o.customerPhone.includes(q);
        const matchInvoice = o.id.toLowerCase().includes(q);
        if (!matchPhone && !matchInvoice) {
          return false;
        }
      }
      const d = new Date(o.date);
      return (
        d.getDate() === now.getDate() &&
        d.getMonth() === now.getMonth() &&
        d.getFullYear() === now.getFullYear()
      );
    });

    const todayRevenue = todayOrders.reduce((acc, o) => acc + o.grandTotal, 0);

    const todayOrdersCount = todayOrders.length;
    const todayOnlineOrdersCount = todayOrders.filter(
      (o) => o.source === "ONLINE",
    ).length;
    const todayOfflineOrdersCount = todayOrders.filter(
      (o) => o.source === "OFFLINE",
    ).length;

    const todayOnlineRevenue = todayOrders
      .filter((o) => o.source === "ONLINE")
      .reduce((acc, o) => acc + o.grandTotal, 0);
    const todayOfflineRevenue = todayOrders
      .filter((o) => o.source === "OFFLINE")
      .reduce((acc, o) => acc + o.grandTotal, 0);

    const todayItemsSold = todayOrders.reduce(
      (acc, o) =>
        acc +
        o.items.reduce((sum, item) => {
          const isGST = item.name && item.name.startsWith("GST (");
          return sum + (isGST ? 0 : item.qty);
        }, 0),
      0,
    );

    // Today's top items
    const todayItemSales: Record<
      string,
      { name: string; revenue: number; qty: number }
    > = {};
    todayOrders.forEach((order) => {
      order.items.forEach((item) => {
        if (!item.name || item.name.startsWith("GST (")) return;
        if (!todayItemSales[item.name])
          todayItemSales[item.name] = { name: item.name, revenue: 0, qty: 0 };
        todayItemSales[item.name].revenue += item.price * item.qty;
        todayItemSales[item.name].qty += item.qty;
      });
    });
    const todayTopItems = Object.values(todayItemSales)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    const monthlyRevenue = orders
      .filter((o) => {
        if (!passesGst(o)) return false;
        const d = new Date(o.date);
        return (
          d.getMonth() === now.getMonth() &&
          d.getFullYear() === now.getFullYear()
        );
      })
      .reduce((acc, o) => acc + o.grandTotal, 0);

    const totalItemsSold = analyticsFilteredOrders.reduce(
      (acc, o) =>
        acc +
        o.items.reduce((sum, item) => {
          const isGST = item.name && item.name.startsWith("GST (");
          return sum + (isGST ? 0 : item.qty);
        }, 0),
      0,
    );

    const categorySales: Record<string, number> = {};
    analyticsFilteredOrders.forEach((order) => {
      order.items.forEach((item) => {
        if (item.name && item.name.startsWith("GST (")) return;
        const cat = item.desc || "Uncategorized";
        if (!categorySales[cat]) categorySales[cat] = 0;
        categorySales[cat] += item.price * item.qty;
      });
    });
    const topCategory =
      Object.keys(categorySales).length > 0
        ? Object.entries(categorySales).sort((a, b) => b[1] - a[1])[0][0]
        : "None";
    const topProduct = topItems[0]?.name || "None";
    return {
      analyticsFilteredOrders,
      totalOrdersCount,
      totalRevenueAmount,
      gstRevenue,
      nonGstRevenue,
      gstOrdersCount,
      nonGstOrdersCount,
      avgOrderValue,
      onlineOrders,
      offlineOrders,
      onlineRevenue,
      offlineRevenue,
      topItems,
      currentWeekNumber,
      weekRevenue,
      maxWeekRevenue,
      monthRevenue,
      maxMonthRevenue,
      totalYearRevenue,
      avgMonthRevenue,
      todayOrders,
      todayRevenue,
      todayOrdersCount,
      todayOnlineOrdersCount,
      todayOfflineOrdersCount,
      todayOnlineRevenue,
      todayOfflineRevenue,
      todayItemsSold,
      todayTopItems,
      monthlyRevenue,
      totalItemsSold,
      topCategory,
      topProduct,
      dayNames,
      monthNames,
      itemSales,
      now,
    };
  }, [
    orders,
    analyticsSearchPhone,
    analyticsPeriod,
    analyticsStartDate,
    analyticsEndDate,
    analyticsGstFilter,
  ]);

  // Money received by method, for the bills on screen. A split bill counts toward
  // each method by its own parts, so Cash + QR + Card always add up to total received.
  const payTotals = (() => {
    const p = {
      cash: 0, gpay: 0, card: 0,
      cashBills: 0, gpayBills: 0, cardBills: 0,
      splitBills: 0, splitTotal: 0, splitCash: 0, splitGpay: 0, splitCard: 0,
    };
    for (const o of analyticsFilteredOrders) {
      const cash = o.paymentMode === "CASH" ? o.grandTotal : o.paymentMode === "SPLIT" ? o.splitCash || 0 : 0;
      const gpay = o.paymentMode === "GPAY" ? o.grandTotal : o.paymentMode === "SPLIT" ? o.splitGpay || 0 : 0;
      const card = o.paymentMode === "CARD" ? o.grandTotal : o.paymentMode === "SPLIT" ? o.splitCard || 0 : 0;
      p.cash += cash; p.gpay += gpay; p.card += card;
      if (cash > 0) p.cashBills++;
      if (gpay > 0) p.gpayBills++;
      if (card > 0) p.cardBills++;
      if (o.paymentMode === "SPLIT") {
        p.splitBills++;
        p.splitTotal += o.grandTotal;
        p.splitCash += o.splitCash || 0;
        p.splitGpay += o.splitGpay || 0;
        p.splitCard += o.splitCard || 0;
      }
    }
    return p;
  })();
  const passesGstScope = (isGst: boolean) =>
    analyticsGstFilter === "all" || (analyticsGstFilter === "gst" ? isGst : !isGst);
  const creditOwed = unpaidCredits.filter((o) => passesGstScope(o.isGst));
  const creditOwedTotal = creditOwed.reduce((a, o) => a + o.grandTotal, 0);
  const creditCollected = analyticsFilteredOrders.filter((o) => o.creditDueDate && o.creditPaidAt);
  const creditCollectedTotal = creditCollected.reduce((a, o) => a + o.grandTotal, 0);
  const openAdvances = advanceOrders.filter(
    (a) => (a.status === "PENDING" || a.status === "READY") && passesGstScope(Boolean(a.is_gst)),
  );
  const advanceBalanceTotal = openAdvances.reduce(
    (a, x) => a + Math.max(0, Number(x.total_amount) - Number(x.deposit_amount)),
    0,
  );
  const advanceDepositTotal = openAdvances.reduce((a, x) => a + Number(x.deposit_amount), 0);
  const rupees = (n: number) =>
    "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen bg-[#FFFFFF] flex items-center justify-center font-sans">
        <div className="flex flex-col items-center gap-3">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[var(--accent)]"></div>
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[var(--accent)]"></div>
          <span className="text-xs text-[#000000] font-bold uppercase tracking-wider">
            Verifying Session...
          </span>
        </div>
      </div>
    );
  }

  if (!isAuthorized) {
    return (
      <div className="relative min-h-dvh overflow-hidden flex flex-col items-center justify-center px-4 pt-8 pb-28 sm:pb-8 font-sans bg-[#121214] text-white">
        {/* Ambient light in the brand colours */}
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_15%_0%,color-mix(in_srgb,var(--accent)_24%,transparent),transparent_55%),radial-gradient(ellipse_at_90%_100%,color-mix(in_srgb,var(--accent)_16%,transparent),transparent_50%)]" />

        <div className="relative w-full max-w-md lg:max-w-4xl grid lg:grid-cols-2 rounded-[2rem] overflow-hidden border border-white/10 bg-[#19191C]/90 backdrop-blur-xl shadow-[0_40px_120px_-30px_rgba(0,0,0,0.9)]">
          <div aria-hidden className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[var(--accent)] to-transparent" />

          {/* Brand panel */}
          <div className="relative flex flex-col items-center justify-center text-center px-8 pt-10 pb-2 lg:py-16 lg:bg-gradient-to-br lg:from-[#393A3C]/45 lg:to-transparent lg:border-r lg:border-white/10">
            {/* Logo inside two fine rings; shown uncropped so any upload fits */}
            <div className="relative w-32 h-32 lg:w-44 lg:h-44">
              <div aria-hidden className="absolute -inset-3 rounded-full border border-white/10" />
              <div aria-hidden className="absolute -inset-6 rounded-full border border-white/[0.05]" />
              <div aria-hidden className="absolute inset-2 rounded-full bg-[var(--accent)] opacity-25 blur-3xl" />
              {shopSettingsLoaded && (
                <img
                  src={shopSettings.logo_data_url || "/logo.png"}
                  alt={`${shopSettings.shop_name} Logo`}
                  className="relative w-full h-full object-contain drop-shadow-[0_18px_30px_rgba(0,0,0,0.55)] animate-in fade-in duration-700"
                />
              )}
            </div>

            <h1 className={`${loginSerif.className} mt-10 text-4xl lg:text-5xl font-semibold tracking-wide leading-tight`}>
              {shopSettings.shop_name}
            </h1>
            <div aria-hidden className="mt-4 flex items-center gap-3">
              <span className="h-px w-12 bg-gradient-to-r from-transparent to-white/40" />
              <span className="w-1.5 h-1.5 rotate-45 bg-[var(--accent)]" />
              <span className="h-px w-12 bg-gradient-to-l from-transparent to-white/40" />
            </div>
            {shopSettings.tagline && (
              <p className="mt-4 text-sm text-white/70">{shopSettings.tagline}</p>
            )}
            {shopSettings.location && (
              <p className="mt-4 text-[10px] font-medium uppercase tracking-[0.3em] text-white/50">
                {shopSettings.location}
              </p>
            )}
          </div>

          {/* Sign-in panel */}
          <div className="flex flex-col justify-center px-7 py-10 sm:px-12 lg:py-16">
            <p className="text-[10px] font-semibold uppercase tracking-[0.35em] text-white/50">
              POS Terminal
            </p>
            <h2 className={`${loginSerif.className} mt-2 text-3xl font-semibold`}>Welcome back</h2>
            <p className="mt-2 text-sm text-white/55">Enter your passcode to continue.</p>

            <form onSubmit={handleVerifyPasscode} className="mt-8">
              <label htmlFor="pos-passcode" className="block text-[10px] font-semibold uppercase tracking-[0.25em] text-white/70 mb-3">
                Security passcode
              </label>
              <div className="relative group">
                <Lock className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-white/40 group-focus-within:text-[var(--accent)] transition-colors" />
                <input
                  id="pos-passcode"
                  type={showPasscode ? "text" : "password"}
                  name="update-pos-passcode"
                  autoComplete="new-password"
                  placeholder="Enter passcode"
                  aria-invalid={Boolean(passcodeError)}
                  aria-describedby={passcodeError ? "pos-passcode-error" : undefined}
                  className="w-full h-14 bg-white/[0.04] border border-white/15 hover:border-white/30 focus:border-[var(--accent)] focus:bg-white/[0.07] focus:ring-4 focus:ring-[var(--accent)]/20 rounded-xl pl-11 pr-12 text-base tracking-wider text-white placeholder:text-white/35 placeholder:tracking-normal focus:outline-none transition-all [&::-ms-reveal]:hidden"
                  value={passcode}
                  onChange={(e) => {
                    setPasscode(e.target.value);
                    if (passcodeError) setPasscodeError("");
                  }}
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => setShowPasscode(!showPasscode)}
                  aria-label={showPasscode ? "Hide passcode" : "Show passcode"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-lg flex items-center justify-center text-white/40 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {passcodeError && (
                <p id="pos-passcode-error" role="alert" className="mt-3 rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs leading-relaxed text-red-200 animate-in fade-in slide-in-from-top-1">
                  {passcodeError}
                </p>
              )}

              <button
                type="submit"
                disabled={isVerifying}
                className="mt-6 w-full h-14 bg-gradient-to-b from-[var(--accent)] to-[var(--accent-strong)] hover:brightness-110 active:scale-[0.99] disabled:opacity-70 disabled:cursor-wait text-[var(--accent-on)] rounded-xl font-semibold text-xs uppercase tracking-[0.3em] transition-all shadow-[0_18px_40px_-14px_var(--accent)] flex items-center justify-center gap-3 group cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                {isVerifying ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Signing in
                  </>
                ) : (
                  <>
                    Sign in
                    <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                  </>
                )}
              </button>
            </form>
          </div>
        </div>

        {/* Footnote */}
        <div className="relative mt-8 text-white/35 text-[10px] font-medium tracking-[0.3em] uppercase text-center">
          {shopSettings.shop_name} Terminal v1.0
        </div>
      </div>
    );
  }

  // Filtered orders for Order History tab
const historyFilteredOrders = salesOrders.filter((order) => {
    const matchId = order.id
      .toLowerCase()
      .includes(orderSearchId.toLowerCase());
    const matchName = order.customerName
      .toLowerCase()
      .includes(orderSearchName.toLowerCase());
    const matchPhone = (order.customerPhone || "").includes(orderSearchPhone);
    const matchSource =
      orderFilterSource === "ALL" || order.source === orderFilterSource;
    const matchGst =
      orderFilterGst === "ALL" || (orderFilterGst === "GST" ? order.isGst : !order.isGst);
    const matchStatus =
      orderFilterStatus === "ALL" ||
      order.status.toUpperCase() === orderFilterStatus.toUpperCase();

    // Period match
    let matchPeriod = true;
    if (historyPeriod !== "all") {
      const orderDate = new Date(order.date);
      const orderTime = orderDate.getTime();
      const now = new Date();

      if (historyPeriod === "today") {
        matchPeriod = orderDate.toDateString() === now.toDateString();
      } else if (historyPeriod === "week") {
        const currentDay = now.getDay();
        const distanceToMon = currentDay === 0 ? -6 : 1 - currentDay;
        const startOfWeek = new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate() + distanceToMon,
        );
        startOfWeek.setHours(0, 0, 0, 0);
        matchPeriod = orderTime >= startOfWeek.getTime();
      } else if (historyPeriod === "month") {
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        matchPeriod = orderTime >= startOfMonth.getTime();
      } else if (historyPeriod === "year") {
        const startOfYear = new Date(now.getFullYear(), 0, 1);
        matchPeriod = orderTime >= startOfYear.getTime();
      } else if (historyPeriod === "custom") {
        const start = historyStartDate ? new Date(historyStartDate) : null;
        if (start) start.setHours(0, 0, 0, 0);
        const end = historyEndDate ? new Date(historyEndDate) : null;
        if (end) end.setHours(23, 59, 59, 999);

        if (start && end) {
          matchPeriod =
            orderTime >= start.getTime() && orderTime <= end.getTime();
        } else if (start) {
          matchPeriod = orderTime >= start.getTime();
        } else if (end) {
          matchPeriod = orderTime <= end.getTime();
        }
      }
    }

    return (
      matchId &&
      matchName &&
      matchPhone &&
      matchSource &&
      matchGst &&
      matchStatus &&
      matchPeriod
    );
  }).sort((a, b) => {
    let comparison = 0;
    if (orderSortField === "date") {
      comparison = new Date(a.date).getTime() - new Date(b.date).getTime();
    } else if (orderSortField === "id") {
      comparison = (a.id || "").localeCompare(b.id || "");
    } else if (orderSortField === "name") {
      comparison = (a.customerName || "").localeCompare(b.customerName || "");
    } else if (orderSortField === "total") {
      comparison = (a.grandTotal || 0) - (b.grandTotal || 0);
    } else if (orderSortField === "status") {
      comparison = (a.status || "").localeCompare(b.status || "");
    }
    return orderSortOrder === "asc" ? comparison : -comparison;
  });

  const handleExportCSV = () => {
    if (historyFilteredOrders.length === 0) {
      alert("No orders available to export.");
      return;
    }

    // CSV Headers padded with spaces to ensure columns default to a readable width in Excel
    const headers = [
      "Order ID          ",
      "Date                   ",
      "Customer Name           ",
      "Customer Phone          ",
      "Source        ",
      "Subtotal      ",
      "Discount      ",
      "Delivery Fee  ",
      "Grand Total   ",
      "Status        ",
      "Items                                                                               ",
    ];

    // CSV Rows
    const rows = historyFilteredOrders.map((o) => {
      const itemsStr = o.items.map((i) => `${i.name} (x${i.qty})`).join("; ");

      // Formatting date: MM/DD/YYYY HH:MM AM/PM as an Excel text formula to prevent ### errors.
      // Date comes from the (backdatable) bill_date; the time comes from the real
      // transaction timestamp (created_at) rendered in IST.
      const dateStr = new Date(o.date).toLocaleDateString("en-IN");
      const timeStr = new Date(o.createdAt || o.date).toLocaleTimeString(
        "en-IN",
        {
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Asia/Kolkata",
        },
      );
      const formattedDate = `"=""${dateStr} ${timeStr}"""`;

      // Formatting phone number as an Excel text formula to prevent scientific notation
      const formattedPhone = o.customerPhone
        ? `"=""${o.customerPhone}"""`
        : `"N/A"`;

      return [
        o.id,
        formattedDate,
        o.customerName,
        formattedPhone,
        o.source,
        o.subtotal,
        o.discount,
        o.deliveryFee,
        o.grandTotal,
        o.status,
        `"${itemsStr.replace(/"/g, '""')}"`,
      ];
    });

    const csvContent = [
      headers.join(","),
      ...rows.map((row) =>
        row
          .map((val) => {
            if (typeof val === "string" && !val.startsWith('"')) {
              return `"${val.replace(/"/g, '""')}"`;
            }
            return val;
          })
          .join(","),
      ),
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute(
      "download",
      `Order_History_${historyPeriod}_${istDate()}.csv`,
    );
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="min-h-screen bg-[#FFFFFF] text-[#000000] flex flex-row font-sans overflow-hidden">
      {/* Catalog Modal */}
      {showCatalogModal && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4"
          onClick={closeCatalogModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="catalog-modal-title"
            onClick={(e) => e.stopPropagation()}
            className="bg-[#FFFFFF] rounded-xl shadow-[0_20px_60px_rgba(0,0,0,0.4)] w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200"
          >
            <div className="px-8 py-6 flex justify-between items-center bg-[#FFFFFF]">
              <h3 id="catalog-modal-title" className="font-bold text-lg text-[#000000] flex items-center gap-3">
                <div className="w-10 h-10 bg-[var(--accent)]/10 rounded-lg flex items-center justify-center">
                  <PackagePlus className="w-5 h-5 text-[var(--accent)]" />
                </div>
                {editingCatalogId ? "Edit Item" : "Add New Item"}
              </h3>
              <button
                onClick={closeCatalogModal}
                aria-label="Close"
                className="w-8 h-8 flex items-center justify-center bg-[#000000] text-[#FFFFFF] hover:bg-black/80 rounded-md transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              className="px-8 py-8 space-y-6"
              onSubmit={(e) => {
                e.preventDefault();
                addToCatalog();
              }}
            >
              <div>
                <label htmlFor="catalog-item-name" className="block text-[10px] font-bold text-[#000000] uppercase tracking-[0.15em] mb-2">
                  Item Name
                </label>
                <input
                  id="catalog-item-name"
                  type="text"
                  placeholder="e.g., A4 DTF Print"
                  className="minimal-input font-bold text-sm"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  autoFocus
                />
              </div>
              <div>
                <label htmlFor="catalog-item-desc" className="block text-[10px] font-bold text-[#000000] uppercase tracking-[0.15em] mb-2">
                  Description (Optional)
                </label>
                <input
                  id="catalog-item-desc"
                  type="text"
                  placeholder="e.g., Full-colour print"
                  className="minimal-input text-sm"
                  value={newCatDesc}
                  onChange={(e) => setNewCatDesc(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="catalog-item-price" className="block text-[10px] font-bold text-[#000000] uppercase tracking-[0.15em] mb-2">
                  Default Price (Optional)
                </label>
                <input
                  id="catalog-item-price"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="e.g., 299"
                  className="minimal-input text-sm font-semibold"
                  value={newCatPrice}
                  onWheel={(e) => e.currentTarget.blur()}
                  onChange={(e) =>
                    setNewCatPrice(e.target.value === "" ? "" : parseFloat(e.target.value))
                  }
                />
              </div>
              <button
                type="submit"
                disabled={isSavingCatalog}
                className="w-full py-4 mt-4 bg-[var(--accent-strong)] hover:bg-[var(--accent)] text-[var(--accent-on)] rounded-lg font-bold text-xs uppercase tracking-[0.15em] transition-colors cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-wait"
              >
                {isSavingCatalog && <Loader2 className="w-4 h-4 animate-spin" />}
                {editingCatalogId ? "Update Catalog Item" : "Save to Catalog"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Mobile/Tablet Sidebar Backdrop */}
      {isSidebarOpen && (
        <div
          onClick={() => setIsSidebarOpen(false)}
          className="fixed inset-0 bg-black/40 backdrop-blur-xs z-30 lg:hidden"
        />
      )}

      {/* Collapsible Left Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 bottom-0 left-0 bg-gradient-to-b from-[var(--accent)] via-[var(--accent-strong)] to-[color-mix(in_srgb,var(--accent)_55%,#000000)] text-[#FFFFFF] flex flex-col justify-between h-screen shrink-0 shadow-2xl z-40 transition-all duration-300 ease-in-out ${isSidebarOpen ? "w-64 border-r border-white/20 translate-x-0" : "w-0 min-w-0 border-r-0 -translate-x-64 overflow-hidden"}`}
      >
        <div className="w-64 flex flex-col justify-between h-full shrink-0 overflow-hidden relative">
          <div className="flex flex-col">
            {/* Header branding */}
            <div className="p-6 border-b border-white/20 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 flex items-center justify-center shrink-0">
                  {shopSettingsLoaded && (
                    <img
                      src={shopSettings.logo_data_url || "/logo.png"}
                      alt={`${shopSettings.shop_name} Logo`}
                      className="w-full h-full object-contain"
                    />
                  )}
                </div>
                <div>
                  <span className="font-black text-sm tracking-tight text-[#FFFFFF] block leading-tight">
                    {shopSettings.shop_name}
                  </span>
                  <span className="text-[9px] text-white/80 font-bold tracking-wider block mt-0.5">
                    {shopSettings.tagline}
                  </span>
                </div>
              </div>

              {/* Close Button Inside Sidebar */}
              <button
                onClick={() => setIsSidebarOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-white/20 flex items-center justify-center text-white font-bold hover:text-white transition-all cursor-pointer"
                title="Close Menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Navigation Links */}
            <nav className="px-4 py-6 space-y-2">
              {canSee("billing") && (
              <button
                onClick={() => {
                  setActiveTab("billing");
                  setCompletedBillData(null);
                  if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
                  window.scrollTo({ top: 0, behavior: "instant" });
                }}
                className={`w-full flex items-center gap-4 px-4 py-3.5 rounded-xl font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer ${
                  activeTab === "billing"
                    ? "bg-white text-[#27272A] shadow-md"
                    : "text-white/90 hover:bg-white/20 hover:text-white"
                }`}
              >
                <Receipt className="w-5 h-5 shrink-0" />
                Billing Panel
              </button>
              )}
              {canSee("advance") && (
              <button
                onClick={() => {
                  setActiveTab("advance");
                  setCompletedBillData(null);
                  if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
                  window.scrollTo({ top: 0, behavior: "instant" });
                }}
                className={`w-full flex items-center gap-4 px-4 py-3.5 rounded-xl font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer relative ${
                  activeTab === "advance"
                    ? "bg-white text-[#27272A] shadow-md"
                    : "text-white/90 hover:bg-white/20 hover:text-white"
                }`}
              >
                <Clock className="w-5 h-5 shrink-0" />
                Advance Orders
                {advanceOrders.filter((a) => a.status === "PENDING" || a.status === "READY").length > 0 && (
                  <span className="ml-auto min-w-[22px] h-[22px] px-1.5 rounded-full text-[10px] font-black flex items-center justify-center bg-[#F59E0B] text-white">
                    {advanceOrders.filter((a) => a.status === "PENDING" || a.status === "READY").length}
                  </span>
                )}
              </button>
              )}
              {canSee("orders") && (
              <button
                onClick={() => {
                  setActiveTab("orders");
                  setCompletedBillData(null);
                  if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
                  window.scrollTo({ top: 0, behavior: "instant" });
                }}
                className={`w-full flex items-center gap-4 px-4 py-3.5 rounded-xl font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer ${
                  activeTab === "orders"
                    ? "bg-white text-[#27272A] shadow-md"
                    : "text-white/90 hover:bg-white/20 hover:text-white"
                }`}
              >
                <History className="w-5 h-5 shrink-0" />
                Order History
              </button>
              )}
              {canSee("credits") && (
                <button
                  onClick={() => {
                    setActiveTab("credits");
                    setCompletedBillData(null);
                    if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
                    window.scrollTo({ top: 0, behavior: "instant" });
                  }}
                  className={`w-full flex items-center gap-4 px-4 py-3.5 rounded-xl font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer ${
                    activeTab === "credits"
                      ? "bg-white text-[#27272A] shadow-md"
                      : "text-white/90 hover:bg-white/20 hover:text-white"
                  }`}
                >
                  <CreditCard className="w-5 h-5 shrink-0" />
                  <span className="text-left">Outstanding Credits</span>
                  {unpaidCredits.length > 0 && (
                    <span className="ml-auto min-w-[22px] h-[22px] px-1.5 rounded-full text-[10px] font-black flex items-center justify-center bg-white text-[var(--accent)] border border-black/10">
                      {unpaidCredits.length}
                    </span>
                  )}
                </button>
              )}
              {canSee("analytics") && (
                <button
                  onClick={() => {
                    setActiveTab("analytics");
                    setCompletedBillData(null);
                    if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
                    window.scrollTo({ top: 0, behavior: "instant" });
                  }}
                  className={`w-full flex items-center gap-4 px-4 py-3.5 rounded-xl font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer ${
                    activeTab === "analytics"
                      ? "bg-white text-[#27272A] shadow-md"
                      : "text-white/90 hover:bg-white/20 hover:text-white"
                  }`}
                >
                  <BarChart2 className="w-5 h-5 shrink-0" />
                  Analytics Dashboard
                </button>
              )}
              {canSee("expenses") && (
                <button
                  onClick={() => {
                    setActiveTab("expenses");
                    setCompletedBillData(null);
                    if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
                    window.scrollTo({ top: 0, behavior: "instant" });
                  }}
                  className={`w-full flex items-center gap-4 px-4 py-3.5 rounded-xl font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer ${
                    activeTab === "expenses"
                      ? "bg-white text-[#27272A] shadow-md"
                      : "text-white/90 hover:bg-white/20 hover:text-white"
                  }`}
                >
                  <Wallet className="w-5 h-5 shrink-0" />
                  Expense Tracker
                </button>
              )}
              {role === "admin" && (
                <button
                  onClick={() => {
                    setActiveTab("settings");
                    setCompletedBillData(null);
                    if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
                    window.scrollTo({ top: 0, behavior: "instant" });
                  }}
                  className={`w-full flex items-center gap-4 px-4 py-3.5 rounded-xl font-bold text-xs uppercase tracking-wider transition-colors cursor-pointer ${
                    activeTab === "settings"
                      ? "bg-white text-[#27272A] shadow-md"
                      : "text-white/90 hover:bg-white/20 hover:text-white"
                  }`}
                >
                  <Settings2 className="w-5 h-5 shrink-0" />
                  Settings
                </button>
              )}

              <div className="pt-4 border-t border-white/20 mt-4">
                <button
                  onClick={handleLogout}
                  className="w-full flex items-center gap-4 px-4 py-3.5 rounded-xl font-bold text-xs uppercase tracking-wider text-white bg-white/10 hover:bg-white/25 hover:shadow-md border border-white/20 transition-all cursor-pointer"
                >
                  <LogOut className="w-5 h-5" />
                  Log Out
                </button>
              </div>
            </nav>
          </div>

          {/* Footer branding */}
          <div className="p-5 border-t border-white/20 bg-white/10 flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-white/20 border border-white/30 flex items-center justify-center text-white font-black text-xs uppercase">
              {role === "admin" ? "A" : (staffName || "S").charAt(0)}
            </div>
            <div>
              <span className="text-xs font-bold text-white block uppercase tracking-wider">
                {role === "admin" ? "Admin Access" : staffName || "Staff Access"}
              </span>
              <span className="text-[9px] text-white/80 font-bold tracking-wider block">
                V2.1.0 • PREMIUM POS
              </span>
            </div>
          </div>
        </div>
      </aside>
      {/* Main Content Area */}
      <main
        ref={mainScrollRef}
        className="flex-1 h-screen overflow-y-auto overflow-x-hidden min-w-0 px-3 sm:px-8 lg:px-12 pt-3 pb-8 relative flex flex-col animate-in fade-in duration-300"
      >
        {/* Global Top Navbar */}
        <header className="flex-shrink-0 flex flex-col sm:flex-row justify-between items-start sm:items-center py-4 border-b border-black/10 w-full mb-6 gap-4">
          <div className="flex items-center gap-4">
            {!isSidebarOpen && (
              <button
                onClick={() => setIsSidebarOpen(true)}
                className="w-9 h-9 bg-white border border-black/10 hover:bg-[#FFFFFF]/40 rounded-lg flex items-center justify-center transition-all shadow-sm cursor-pointer"
                title="Open Menu"
              >
                <Menu className="w-4.5 h-4.5 text-[var(--accent)]" />
              </button>
            )}
            <div>
              <h1 className="text-lg font-black text-[#000000] tracking-tight">
                {shopSettings.shop_name}
              </h1>
            </div>
          </div>

          {/* OFFLINE / ONLINE Toggle (only shown when billing tab is active) */}
          {canSee("credits") && activeTab !== "credits" && activeTab !== "orders" && dueCredits.length > 0 && (
          <button
            onClick={() => setActiveTab("credits")}
            className="print:hidden w-full mb-3 flex items-center justify-between gap-3 text-left bg-amber-50 border border-amber-300 rounded-xl px-4 py-2.5 text-xs font-bold text-amber-900 cursor-pointer hover:bg-amber-100"
          >
            <span>
              {dueCredits.length} credit {dueCredits.length === 1 ? "bill is" : "bills are"} due or overdue · ₹
              {dueCredits.reduce((t, o) => t + o.grandTotal, 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
            </span>
            <span className="uppercase tracking-wider text-[10px]">View</span>
          </button>
        )}
        {canSee("billing") && activeTab === "billing" && (
            <div className="flex items-center bg-[#FFFFFF]/60 border border-black/10 rounded-full p-1 shadow-sm">
              <button
                onClick={() => setIsOnline(false)}
                className={`flex items-center gap-2 px-4 py-1.5 rounded-full text-[10px] font-bold tracking-wider transition-all uppercase cursor-pointer ${!isOnline ? "bg-[#27272A] text-[#FFFFFF] shadow-sm" : "text-[#000000] hover:text-[#000000]"}`}
              >
                <span className="w-2 h-2 rounded-full bg-[#27272A]"></span>
                OFFLINE (POS)
              </button>
              <button
                onClick={() => setIsOnline(true)}
                className={`flex items-center gap-2 px-4 py-1.5 rounded-full text-[10px] font-bold tracking-wider transition-all uppercase cursor-pointer ${isOnline ? "bg-[#00A86B] text-[#FFFFFF] shadow-sm" : "text-[#000000] hover:text-[#000000]"}`}
              >
                <span className="w-2 h-2 rounded-full bg-[#00A86B]"></span>
                ONLINE ORDER
              </button>
            </div>
          )}
        </header>

        {/* Bill Generated — shown as a modal over the billing screen (not a new page) */}
        {completedBillData && (
          <div className="fixed inset-0 z-[390] flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="flex flex-col gap-4 w-full max-w-[640px] min-w-0 bg-white rounded-2xl shadow-2xl p-4 sm:p-5 max-h-[94vh] overflow-y-auto animate-in zoom-in-95 duration-200">
              {/* Header Bar */}
              <div className="flex justify-between items-center pb-2 border-b border-black/10">
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="text-xl sm:text-2xl font-black text-[#000000] tracking-tight">
                      Bill Generated
                    </h1>
                    <span
                      className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded ${completedBillData.isGst ? "bg-[var(--accent)]/10 text-[var(--accent)]" : "bg-black/5 text-[#111827]"}`}
                    >
                      {completedBillData.isGst ? "GST" : "Non-GST"}
                    </span>
                  </div>
                  <p className="text-[11px] font-mono font-bold text-[var(--accent)] mt-0.5">
                    #{completedBillData.id}
                  </p>
                </div>
                <button
                  onClick={() => {
                    setCompletedBillData(null);
                    if (canSee("billing")) setActiveTab("billing");
                  }}
                  className="bg-black hover:bg-black/80 text-white px-3.5 py-1.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  New Sale
                </button>
              </div>

              {/* Payment Receipt Card */}
              <div className="bg-white rounded-xl p-4 sm:p-5 border border-black/10 shadow-xs space-y-3">
                <div className="text-[10px] font-extrabold text-gray-400 uppercase tracking-widest border-b border-gray-100 pb-2 flex justify-between items-center">
                  <span>Payment Receipt</span>
                  <span className="text-[9px] font-black text-[var(--accent)] bg-black/5 px-2 py-0.5 rounded">
                    {completedBillData.paymentMode === "SPLIT"
                      ? `Split · ${SPLIT_METHODS.filter(
                          (m) =>
                            ((m === "CASH"
                              ? completedBillData.splitCash
                              : m === "GPAY"
                                ? completedBillData.splitGpay
                                : completedBillData.splitCard) || 0) > 0,
                        )
                          .map((m) => PAYMENT_LABELS[m])
                          .join(" + ")}`
                      : PAYMENT_LABELS[completedBillData.paymentMode as OrderPaymentMode] ?? "Cash"}
                  </span>
                </div>

                {completedBillData.isGst && Number(completedBillData.gstAmount) > 0 && (() => {
                  const gst = Number(completedBillData.gstAmount) || 0;
                  const halfPct = (Number(completedBillData.gstPercentage) || 0) / 2;
                  const cgst = Math.round((gst / 2) * 100) / 100;
                  const sgst = Math.round((gst - cgst) * 100) / 100;
                  const fmt = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                  return (
                    <div className="space-y-1 text-xs pb-2 border-b border-gray-100">
                      <div className="flex justify-between">
                        <span className="font-semibold text-gray-600">Subtotal</span>
                        <span className="font-bold text-black">₹{fmt(completedBillData.subtotal)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-semibold text-gray-600">CGST @ {halfPct}%</span>
                        <span className="font-bold text-black">₹{fmt(cgst)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-semibold text-gray-600">SGST @ {halfPct}%</span>
                        <span className="font-bold text-black">₹{fmt(sgst)}</span>
                      </div>
                    </div>
                  );
                })()}

                <div className="flex justify-between items-center text-xs">
                  <span className="font-semibold text-gray-600">
                    Grand Total
                  </span>
                  <span className="text-xl font-black text-black">
                    ₹
                    {completedBillData.grandTotal.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                    })}
                  </span>
                </div>

                {completedBillData.paymentMode === "SPLIT" &&
                  (
                    [
                      ["Cash", completedBillData.splitCash],
                      ["QR / GPay", completedBillData.splitGpay],
                      ["Card", completedBillData.splitCard],
                    ] as const
                  )
                    .filter(([, amt]) => (amt || 0) > 0)
                    .map(([label, amt]) => (
                      <div key={label} className="flex justify-between items-center text-xs">
                        <span className="font-semibold text-gray-600">
                          Paid by {label}
                        </span>
                        <span className="text-sm font-bold text-black">
                          ₹
                          {(amt || 0).toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                          })}
                        </span>
                      </div>
                    ))}

                {completedBillData.paymentMode === "CREDIT" && (
                  <div className="bg-amber-50 border border-amber-300 rounded-lg p-3 flex justify-between items-center">
                    <span className="text-xs font-bold text-amber-900">
                      Balance Due (on credit)
                      <span className="block text-[10px] font-semibold">
                        Due {new Date((completedBillData as CompletedOrder).creditDueDate || "").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
                      </span>
                    </span>
                    <span className="text-base font-black text-amber-900">
                      ₹{completedBillData.grandTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                )}

                <div className={completedBillData.paymentMode === "CREDIT" ? "hidden" : "flex justify-between items-center text-xs"}>
                  <span className="font-semibold text-gray-600">
                    {completedBillData.paymentMode === "GPAY"
                      ? "Paid via QR / GPay"
                      : completedBillData.paymentMode === "CARD"
                        ? "Paid by Card"
                        : completedBillData.paymentMode === "SPLIT"
                        ? "Total Received"
                        : "Amount Received"}
                  </span>
                  <span className="text-sm font-black text-black">
                    ₹
                    {(
                      (completedBillData.cashReceived || completedBillData.grandTotal) +
                      prevBalanceTotal(completedBillData.prevBalance)
                    ).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </span>
                </div>

                {completedBillData.prevBalance?.map((d) => (
                  <div key={d.advanceId} className="flex justify-between items-center text-xs">
                    <span className="font-semibold text-gray-600">
                      {d.paid === false ? "Previous balance still due" : "Includes previous balance"} ({d.advanceId})
                    </span>
                    <span className={`font-black ${d.paid === false ? "text-[#DC2626]" : "text-black"}`}>
                      ₹{d.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                ))}

                {/* Balance Returned Box — cash change only */}
                {(completedBillData.paymentMode === "CASH" ||
                  completedBillData.paymentMode === "SPLIT") && (
                  <div className="bg-[#F4F4F5] border border-[#E4E4E7] rounded-lg p-3 sm:p-3.5 flex justify-between items-center mt-1">
                    <span className="text-xs font-bold text-[var(--accent-strong)]">
                      Balance Returned
                    </span>
                    <span className="text-base sm:text-lg font-black text-[var(--accent-strong)]">
                      ₹
                      {Math.max(
                        0,
                        (completedBillData.cashReceived || 0) -
                          completedBillData.grandTotal,
                      ).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                )}
              </div>

              {/* Action Buttons Bar */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <button
                  onClick={() => setPrintModalData({ id: completedBillData.id, type: "invoice" })}
                  className="bg-white border border-gray-300 hover:bg-gray-50 text-black py-2.5 px-3 rounded-lg font-bold text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-[var(--accent)]" />
                  Print Receipt
                </button>
                <button
                  onClick={() => setActiveInvoiceId(completedBillData.id)}
                  className="bg-white border border-gray-300 hover:bg-gray-50 text-black py-2.5 px-3 rounded-lg font-bold text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5 text-[var(--accent)]" />
                  View
                </button>
                <button
                  onClick={() => resendWhatsApp(completedBillData)}
                  className="bg-[#10B981] hover:bg-[#059669] text-white py-2.5 px-3 rounded-lg font-bold text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                >
                  <svg
                    className="w-3.5 h-3.5"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 0 0-.57-.012c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z" />
                  </svg>
                  WhatsApp Invoice
                </button>
              </div>

              {/* Items Sold Card */}
              <div className="bg-white rounded-xl p-4 sm:p-5 border border-black/10 shadow-xs space-y-3">
                <div className="text-[10px] font-extrabold text-gray-400 uppercase tracking-widest border-b border-gray-100 pb-2">
                  Items Sold
                </div>

                <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                  {completedBillData.items.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex justify-between items-center text-xs py-1 border-b border-gray-50 last:border-none"
                    >
                      <span className="font-semibold text-black">
                        {item.name}{" "}
                        <span className="text-gray-400 font-bold text-[10px] ml-1">
                          × {item.qty} {item.qty === 1 ? "piece" : "pieces"}
                        </span>
                      </span>
                      <span className="font-bold text-black">
                        ₹
                        {(item.price * item.qty).toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── Advance Order created — shareable receipt modal ─────── */}
        {advanceReceipt && (
          <div className="fixed inset-0 z-[395] flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="flex flex-col gap-4 w-full max-w-[520px] min-w-0 bg-white rounded-2xl shadow-2xl p-4 sm:p-5 max-h-[94vh] overflow-y-auto animate-in zoom-in-95 duration-200">
              <div className="flex justify-between items-center pb-2 border-b border-black/10">
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="text-xl sm:text-2xl font-black text-[#000000] tracking-tight">
                      Advance Order Saved
                    </h1>
                    <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-[#FEF3C7] text-[#B45309]">
                      Deposit
                    </span>
                  </div>
                  <p className="text-[11px] font-mono font-bold text-[var(--accent)] mt-0.5">
                    #{advanceReceipt.id}
                  </p>
                </div>
                <button
                  onClick={() => {
                    setAdvanceReceipt(null);
                    setActiveTab("advance");
                  }}
                  className="bg-black hover:bg-black/80 text-white px-3.5 py-1.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  New Sale
                </button>
              </div>

              {/* Deposit Receipt Card */}
              <div className="bg-white rounded-xl p-4 sm:p-5 border border-black/10 shadow-xs space-y-3">
                <div className="text-[10px] font-extrabold text-gray-400 uppercase tracking-widest border-b border-gray-100 pb-2">
                  Advance Receipt — {advanceReceipt.customerName}
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="font-semibold text-gray-600">Order Total</span>
                  <span className="text-lg font-black text-black">
                    ₹{advanceReceipt.total.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="font-semibold text-gray-600">Deposit Paid</span>
                  <span className="text-sm font-black text-[#166534]">
                    ₹{advanceReceipt.deposit.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="bg-[#FEE2E2] border border-[#DC2626]/30 rounded-lg p-3 sm:p-3.5 flex justify-between items-center mt-1">
                  <span className="text-xs font-bold text-[#991B1B]">Balance Due</span>
                  <span className="text-base sm:text-lg font-black text-[#991B1B]">
                    ₹{advanceReceipt.balance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

              {/* Action Buttons Bar */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  onClick={() => printAdvanceReceipt(advanceReceipt.id)}
                  className="bg-white border border-gray-300 hover:bg-gray-50 text-black py-2.5 px-3 rounded-lg font-bold text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-[var(--accent)]" />
                  Print Receipt
                </button>
                <button
                  onClick={() => shareAdvanceReceiptWhatsApp(advanceReceipt)}
                  className="bg-[#10B981] hover:bg-[#059669] text-white py-2.5 px-3 rounded-lg font-bold text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                >
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 0 0-.57-.012c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z" />
                  </svg>
                  WhatsApp
                </button>
              </div>
            </div>
          </div>
        )}

        {canSee("billing") && activeTab === "billing" && (
            <div className="flex-1 flex flex-col gap-6 max-w-[1400px] min-w-0 mx-auto w-full">
              {/* Subheader Accent Bar and Title */}
              <div className="flex justify-between items-center py-2 border-b border-black/10 w-full">
                <div className="flex items-center gap-4">
                  <span className="w-1.5 h-8 bg-[var(--accent)] rounded-full"></span>
                  <div>
                    <h2 className="text-xl font-black text-[#000000] tracking-tight">
                      POS Billing Panel
                    </h2>
                    <p className="text-[11px] text-[#000000] font-semibold mt-0.5">
                      Quick Invoice generator & database synced checkout
                    </p>
                  </div>
                </div>
              </div>

              {/* Grid Layout */}
              <div className="flex flex-col lg:flex-row gap-8 w-full">
                {/* Left Column */}
                <div className="w-full lg:w-[60%] xl:w-[65%] flex flex-col gap-6 h-auto lg:h-full">
                  {/* Customer Details */}
                  <div className="flex-shrink-0 bg-white border border-black/10 rounded-xl p-4 sm:p-6 shadow-sm hover:shadow-[0_8px_30px_rgb(0,0,0,0.06)] transition-all duration-300 relative group">
                    <h2 className="text-base font-black flex items-center gap-3 text-[#000000] mb-6 tracking-tight">
                      <User className="w-4 h-4 text-[var(--accent)]" />
                      Customer Details
                    </h2>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-6">
                      <div>
                        <label className="block text-[10px] font-bold text-[#000000] uppercase tracking-[0.15em] mb-2">
                          Customer Name
                        </label>
                        <CustomerSuggestInput
                          field="name"
                          customers={savedCustomers}
                          onOpen={loadSavedCustomers}
                          onPick={fillCustomer}
                          type="text"
                          placeholder="Walk-in Customer"
                          className="w-full bg-[#FFFFFF]/40 border border-black/10 hover:border-black/10 focus:border-[var(--accent)] focus:bg-white rounded-lg px-4 py-2.5 text-[#000000] text-sm font-semibold focus:outline-none transition-colors placeholder:text-[#000000] placeholder:font-normal shadow-sm"
                          value={customerName}
                          onValue={setCustomerName}
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-[#000000] uppercase tracking-[0.15em] mb-2">
                          Mobile Number (WhatsApp)
                        </label>
                        <CustomerSuggestInput
                          field="phone"
                          customers={savedCustomers}
                          onOpen={loadSavedCustomers}
                          onPick={fillCustomer}
                          type="tel"
                          placeholder="Enter 10-digit number"
                          maxLength={10}
                          className="w-full bg-[#FFFFFF]/40 border border-black/10 hover:border-black/10 focus:border-[var(--accent)] focus:bg-white rounded-lg px-4 py-2.5 text-[#000000] text-sm font-semibold focus:outline-none transition-colors placeholder:text-[#000000] placeholder:font-normal shadow-sm"
                          value={customerPhone}
                          onValue={(v) => setCustomerPhone(v.replace(/\D/g, "").slice(0, 10))}
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-[#000000] uppercase tracking-[0.15em] mb-2 flex items-center justify-between">
                          <span className="flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-[var(--accent)]" />
                            Bill Date
                          </span>
                          <span className="text-[9px] text-[var(--accent)] font-extrabold uppercase">
                            Custom / Past
                          </span>
                        </label>
                        <input
                          type="date"
                          max={istDate()}
                          className="w-full bg-[#FFFFFF]/40 border border-black/10 hover:border-black/10 focus:border-[var(--accent)] focus:bg-white rounded-lg px-4 py-2.5 text-[#000000] text-sm font-bold focus:outline-none transition-colors cursor-pointer shadow-sm"
                          value={customOrderDate}
                          onChange={(e) => setCustomOrderDate(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="mt-6">
                      <label className="block text-[10px] font-bold text-[#000000] uppercase tracking-[0.15em] mb-2">
                        Customer Address (Optional)
                      </label>
                      <input
                        type="text"
                        placeholder="Enter full address"
                        className="w-full bg-[#FFFFFF]/40 border border-black/10 hover:border-black/10 focus:border-[var(--accent)] focus:bg-white rounded-lg px-4 py-2.5 text-[#000000] text-sm font-semibold focus:outline-none transition-colors placeholder:text-[#000000] placeholder:font-normal shadow-sm"
                        value={customerAddress}
                        onChange={(e) => setCustomerAddress(e.target.value)}
                      />
                    </div>
                    {applyGST && askGstin && (
                      <div className="mt-6">
                        <label className="block text-[10px] font-bold text-[#000000] uppercase tracking-[0.15em] mb-2">
                          Business Name (Optional)
                        </label>
                        <input
                          type="text"
                          maxLength={120}
                          placeholder="e.g. ABC Apparels"
                          className="w-full bg-[#FFFFFF]/40 border border-black/10 focus:border-[var(--accent)] focus:bg-white rounded-lg px-4 py-2.5 text-[#000000] text-sm font-semibold focus:outline-none transition-colors shadow-sm mb-6"
                          value={customerBusiness}
                          onChange={(e) => setCustomerBusiness(e.target.value)}
                        />
                        <label className="block text-[10px] font-bold text-[#000000] uppercase tracking-[0.15em] mb-2">
                          Customer GSTIN (Optional, for business buyers)
                        </label>
                        <input
                          type="text"
                          maxLength={15}
                          placeholder="e.g. 33AAAAA0000A1Z5"
                          className="w-full bg-[#FFFFFF]/40 border border-black/10 focus:border-[var(--accent)] focus:bg-white rounded-lg px-4 py-2.5 text-[#000000] text-sm font-semibold font-mono uppercase focus:outline-none transition-colors shadow-sm"
                          value={customerGstin}
                          onChange={(e) => setCustomerGstin(normalizeGstin(e.target.value))}
                        />
                      </div>
                    )}
                    {askBank && (
                    <fieldset className="mt-6">
                      <legend className="block text-[10px] font-bold text-[#000000] uppercase tracking-[0.15em] mb-2">
                        Customer Bank Details (Optional)
                      </legend>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {(
                          [
                            ["name", "Bank name", 80],
                            ["account", "Account number", 40],
                            ["ifsc", "IFSC code", 20],
                            ["branch", "Branch", 80],
                          ] as const
                        ).map(([key, label, max]) => (
                          <input
                            key={key}
                            type="text"
                            aria-label={`Customer ${label}`}
                            placeholder={label}
                            maxLength={max}
                            className="w-full bg-[#FFFFFF]/40 border border-black/10 focus:border-[var(--accent)] focus:bg-white rounded-lg px-4 py-2.5 text-[#000000] text-sm font-semibold focus:outline-none transition-colors shadow-sm"
                            value={customerBank[key]}
                            onChange={(e) =>
                              setCustomerBank((prev) => ({
                                ...prev,
                                [key]: key === "ifsc" ? e.target.value.toUpperCase() : e.target.value,
                              }))
                            }
                          />
                        ))}
                      </div>
                    </fieldset>
                    )}
                  </div>

                  {/* Order Items Ledger */}
                  <div className="flex-1 bg-white border border-black/10 rounded-xl shadow-sm hover:shadow-[0_8px_30px_rgb(0,0,0,0.06)] transition-all duration-300 flex flex-col overflow-visible">
                    <div className="flex-shrink-0 flex flex-col sm:flex-row justify-between items-start sm:items-center px-4 sm:px-6 pt-4 sm:pt-6 pb-2 border-b border-transparent gap-4">
                      <h2 className="text-base font-black flex items-center gap-3 text-[#000000] tracking-tight">
                        <Receipt className="w-4 h-4 text-[var(--accent)]" />
                        Order Items
                      </h2>
                      <div className="flex flex-wrap gap-2 w-full sm:w-auto justify-start sm:justify-end">
                        <button
                          onClick={clearOrder}
                          className="text-[10px] font-bold text-[#000000] bg-[#FFFFFF] hover:bg-[#FFFFFF] border border-black/10 px-4 py-2 rounded-lg uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Clear Order
                        </button>
                        <button
                          onClick={() => {
                            resetCatalogForm();
                            setEditingCatalogId(null);
                            setCatalogTargetRowId(null);
                            setShowCatalogModal(true);
                          }}
                          className="text-[10px] font-bold text-[#000000] bg-[#FFFFFF] hover:bg-[#FFFFFF] border border-black/10 px-4 py-2 rounded-lg uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <PackagePlus className="w-3.5 h-3.5 text-[var(--accent)]" />{" "}
                          Add To Catalog
                        </button>
                        <button
                          onClick={addItem}
                          className="text-[10px] font-bold text-[var(--accent)] bg-[var(--accent)]/5 hover:bg-[var(--accent)]/10 border border-[var(--accent)]/20 px-4 py-2 rounded-lg uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" /> Add Custom Item
                        </button>
                      </div>
                    </div>

                    <div className="flex-1 px-4 sm:px-6 pb-4 sm:pb-6 overflow-visible">
                      {/* Table Header */}
                      <div className="hidden sm:grid grid-cols-12 gap-4 pb-3 border-b border-black/10 text-[9px] font-black text-[#000000] uppercase tracking-[0.15em] mt-4 mb-2">
                        <div className="col-span-7 pl-2">
                          Item Name / Description
                        </div>
                        <div className="col-span-2 text-center">Price (₹)</div>
                        <div className="col-span-2 text-center">Qty</div>
                        <div className="col-span-1"></div>
                      </div>

                      {/* Items List */}
                      <div className="space-y-4 pt-2 overflow-visible">
                        {items.map((item) => (
                          <div
                            key={item.id}
                            className="flex flex-col sm:grid sm:grid-cols-12 gap-3 sm:gap-4 items-stretch sm:items-center group border-b border-transparent pb-4 pt-1 overflow-visible relative"
                          >
                            {/* Item Name / Description Input + Catalog Button */}
                            <div className="col-span-7 relative flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full">
                              <input
                                type="text"
                                placeholder="Type custom item name..."
                                className="flex-1 bg-white border border-black/10 focus:border-[var(--accent)] rounded-lg px-4 py-2 text-xs font-semibold text-[#000000] focus:outline-none transition-colors placeholder:text-[#000000] min-w-0"
                                value={item.name}
                                onChange={(e) =>
                                  updateItem(item.id, "name", e.target.value)
                                }
                              />
                              <button
                                onClick={() => {
                                  setActiveCatalogRowId(
                                    activeCatalogRowId === item.id
                                      ? null
                                      : item.id,
                                  );
                                  setCatalogSearch("");
                                  setCatalogPicks([]);
                                }}
                                className="flex items-center justify-center gap-1.5 border border-[var(--accent)]/30 bg-[var(--accent)]/5 text-[var(--accent)] hover:bg-[var(--accent)]/10 px-3 py-2 rounded-lg text-[10px] font-bold transition-colors uppercase tracking-wider shrink-0 cursor-pointer w-full sm:w-auto"
                              >
                                <List className="w-3.5 h-3.5" />
                                Catalog
                              </button>

                              {/* Automatic offer applied to this line */}
                              {(item.offerPct ?? 0) > 0 && (
                                <span className="absolute -top-1 right-0 sm:right-[calc(100%+0.5rem)] text-[9px] font-black uppercase tracking-widest text-[#15803D] bg-[#15803D]/10 border border-[#15803D]/30 px-1.5 py-0.5 rounded">
                                  Offer −{item.offerPct}%
                                  {item.originalPrice
                                    ? ` · ₹${item.originalPrice.toLocaleString("en-IN")} → ₹${item.price.toLocaleString("en-IN")}`
                                    : " applied"}
                                </span>
                              )}

                              {/* Catalog Dropdown Popover */}
                              {activeCatalogRowId === item.id && (
                                <div className="absolute z-[80] top-full left-0 mt-1 w-full sm:w-80 max-w-[calc(100vw-2.5rem)] bg-[#FFFFFF] border-2 border-black/10 rounded-lg shadow-2xl overflow-hidden animate-in fade-in slide-in-from-top-2 duration-150">
                                  <div className="p-2 border-b border-black/10 bg-[#FFFFFF] flex items-center justify-between gap-2">
                                    <input
                                      type="text"
                                      placeholder="Search catalog items..."
                                      aria-label="Search catalog items"
                                      className="w-full bg-white border border-black/10 focus:border-[var(--accent)] rounded-md px-3 py-1.5 text-xs font-semibold focus:outline-none transition-colors"
                                      value={catalogSearch}
                                      onChange={(e) => setCatalogSearch(e.target.value)}
                                      autoFocus
                                    />
                                    <button
                                      onClick={() => setActiveCatalogRowId(null)}
                                      aria-label="Close catalog"
                                      className="text-[#000000] hover:text-tertiary cursor-pointer"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>
                                  <div className="max-h-48 overflow-y-auto">
                                    {(() => {
                                      const list = catalog.filter((c) => catalogMatches(c, catalogSearch));
                                      return list.length > 0 ? (
                                        list.map((catItem) => (
                                          <div
                                            key={catItem.id}
                                            className="w-full flex items-center border-b border-transparent last:border-0 hover:bg-[#FFFFFF] transition-colors"
                                          >
                                            <button
                                              type="button"
                                              role="checkbox"
                                              aria-checked={catalogPicks.includes(catItem.id)}
                                              className={`relative flex-1 text-left pl-12 pr-4 py-2.5 flex flex-col cursor-pointer ${catalogPicks.includes(catItem.id) ? "bg-[var(--accent)]/10" : ""}`}
                                              onClick={() => toggleCatalogPick(catItem.id)}
                                            >
                                              <span
                                                className={`absolute left-4 top-1/2 -translate-y-1/2 flex h-4 w-4 items-center justify-center rounded border text-[11px] font-black leading-none ${catalogPicks.includes(catItem.id) ? "border-[var(--accent)] bg-[var(--accent)] text-white" : "border-black/30 bg-white text-transparent"}`}
                                              >
                                                ✓
                                              </span>
                                              <span className="text-xs font-bold text-[#000000]">{catItem.name}</span>
                                              {catItem.desc && (
                                                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#000000] mt-0.5">
                                                  {catItem.desc}
                                                </span>
                                              )}
                                              {catItem.price ? (
                                                <span className="text-[10px] font-bold text-[var(--accent)] mt-0.5">
                                                  ₹{catItem.price.toLocaleString("en-IN")}
                                                </span>
                                              ) : null}
                                            </button>
                                            <div className="flex shrink-0">
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  openEditCatalog(catItem);
                                                  setActiveCatalogRowId(null);
                                                }}
                                                className="px-3 py-2.5 text-[#000000] hover:text-[var(--accent)] transition-colors cursor-pointer"
                                                title="Edit item"
                                                aria-label={`Edit ${catItem.name}`}
                                              >
                                                <Pencil className="w-4 h-4" />
                                              </button>
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  if (window.confirm(`Delete "${catItem.name}" from the catalog?`)) {
                                                    deleteFromCatalog(catItem.id);
                                                  }
                                                }}
                                                className="px-3 py-2.5 text-[#000000] hover:text-tertiary transition-colors cursor-pointer"
                                                title="Delete item"
                                                aria-label={`Delete ${catItem.name}`}
                                              >
                                                <Trash2 className="w-4 h-4" />
                                              </button>
                                            </div>
                                          </div>
                                        ))
                                      ) : (
                                        <div className="px-4 py-4 text-center">
                                          <div className="text-xs text-[#000000] font-semibold mb-2">
                                            {catalog.length === 0
                                              ? "No catalog items yet"
                                              : `No items match "${catalogSearch}"`}
                                          </div>
                                          <button
                                            onClick={() => {
                                              resetCatalogForm();
                                              setEditingCatalogId(null);
                                              setNewCatName(catalogSearch);
                                              setCatalogTargetRowId(item.id);
                                              setShowCatalogModal(true);
                                              setActiveCatalogRowId(null);
                                            }}
                                            className="text-[10px] font-bold text-[var(--accent)] bg-[var(--accent)]/10 hover:bg-[var(--accent)]/20 px-3 py-1.5 rounded uppercase tracking-wider transition-colors cursor-pointer"
                                          >
                                            + Add to Catalog
                                          </button>
                                        </div>
                                      );
                                    })()}
                                  </div>
                                  <div className="flex items-center gap-2 border-t border-black/10 bg-white p-2">
                                    {catalogPicks.length > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => setCatalogPicks([])}
                                        className="px-3 py-2 rounded-md text-[10px] font-bold uppercase tracking-wider text-black/60 hover:text-black cursor-pointer"
                                      >
                                        Clear
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={catalogPicks.length === 0}
                                      onClick={() => addCatalogPicks(item.id)}
                                      className="flex-1 rounded-md bg-[var(--accent)] py-2 text-[10px] font-black uppercase tracking-wider text-white disabled:cursor-not-allowed disabled:bg-gray-300 cursor-pointer"
                                    >
                                      {catalogPicks.length === 0
                                        ? "Tick products to add"
                                        : `Add ${catalogPicks.length} product${catalogPicks.length === 1 ? "" : "s"}`}
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Price, Qty, and Trash (Grid on mobile to prevent overflow, grid on desktop) */}
                            <div className="col-span-5 grid grid-cols-[minmax(0,1fr)_auto_auto] sm:grid-cols-5 gap-2 sm:gap-4 w-full items-center">
                              {/* Price Input */}
                              <div className="sm:col-span-2 flex items-center gap-1.5 sm:gap-2 sm:block min-w-0 w-full">
                                <span className="text-[10px] font-bold text-[#000000] uppercase sm:hidden shrink-0">
                                  Price:
                                </span>
                                <input
                                  type="number"
                                  className="w-full min-w-0 text-center bg-white border border-black/10 focus:border-[var(--accent)] rounded-lg px-2 sm:px-3 py-2 text-xs font-semibold text-[#000000] focus:outline-none transition-colors"
                                  value={item.price || ""}
                                  onChange={(e) =>
                                    updateItem(
                                      item.id,
                                      "price",
                                      parseFloat(e.target.value) || 0,
                                    )
                                  }
                                  onWheel={(e) => e.currentTarget.blur()}
                                  placeholder="0"
                                />
                              </div>

                              {/* Quantity Counter */}
                              <div className="sm:col-span-2 flex items-center justify-end gap-1.5 sm:gap-2 sm:block shrink-0">
                                <span className="text-[10px] font-bold text-[#000000] uppercase sm:hidden shrink-0">
                                  Qty:
                                </span>
                                <div className="flex items-center border border-black/10 bg-white rounded-lg overflow-hidden h-[36px] max-w-[90px] shrink-0">
                                  <button
                                    className="w-7 h-full flex items-center justify-center text-[#000000] hover:bg-[#FFFFFF] hover:text-tertiary font-bold text-xs transition-colors cursor-pointer"
                                    onClick={() =>
                                      handleQtyChange(item.id, item.qty - 1)
                                    }
                                  >
                                    −
                                  </button>
                                  <span className="flex-1 text-center font-bold text-xs text-[#000000] min-w-[18px]">
                                    {item.qty}
                                  </span>
                                  <button
                                    className="w-7 h-full flex items-center justify-center text-[#000000] hover:bg-[#FFFFFF] hover:text-tertiary font-bold text-xs transition-colors cursor-pointer"
                                    onClick={() =>
                                      handleQtyChange(item.id, item.qty + 1)
                                    }
                                  >
                                    +
                                  </button>
                                </div>
                              </div>

                              {/* Trash Button */}
                              <div className="sm:col-span-1 flex justify-end shrink-0">
                                <button
                                  onClick={() => removeItem(item.id)}
                                  className="text-[#000000] hover:text-[#27272A] hover:bg-[#F4F4F5] p-2 rounded-lg border border-black/10 hover:border-transparent transition-colors flex items-center justify-center cursor-pointer"
                                  title="Remove Item"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>{" "}
                {/* Right Column - Premium Light Order Panel */}
                <div className="w-full lg:w-[40%] xl:w-[35%] flex flex-col shrink-0 bg-white text-[#000000] border border-black/10 rounded-2xl shadow-sm lg:sticky lg:top-28 lg:self-start transition-all duration-500 hover:shadow-[0_8px_30px_rgb(0,0,0,0.06)] hover:-translate-y-1 overflow-hidden group">
                  <div className="p-4 sm:p-6 pb-4 border-b border-black/10 flex justify-between items-center bg-[#FFFFFF]">
                    <h2 className="text-base font-black flex items-center gap-3 text-[#000000] tracking-tight">
                      <ShoppingBag className="w-4 h-4 text-[var(--accent)]" />
                      Current Order
                    </h2>
                    <span
                      className={`flex items-center gap-2 bg-white border border-black/10 px-3 py-1 rounded-full font-bold text-[9px] ${isOnline ? "text-[#00A86B]" : "text-[#27272A]"}`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${isOnline ? "bg-[#00A86B]" : "bg-[#27272A]"}`}
                      ></span>
                      {isOnline ? "ONLINE ORDER" : "OFFLINE (POS)"}
                    </span>
                  </div>

                  <div className="p-4 sm:p-6 space-y-5">
                    {/* Customer Details Box */}
                    <div className="bg-[#FFFFFF]/40 border border-black/10 rounded-xl p-4 space-y-2.5">
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-[#000000] font-semibold">
                          SOURCE
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[9px] font-bold tracking-widest border ${isOnline ? "border-[#00A86B] text-[#00A86B] bg-[#00A86B]/10" : "border-[#27272A] text-[#27272A] bg-[#27272A]/10"}`}
                        >
                          {isOnline ? "ONLINE" : "OFFLINE"}
                        </span>
                      </div>
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-[#000000] font-semibold">
                          CUSTOMER
                        </span>
                        <span className="font-bold text-[#000000] truncate max-w-[65%] text-right">
                          {customerName || "-"}
                        </span>
                      </div>
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-[#000000] font-semibold">
                          PHONE
                        </span>
                        <span className="font-bold text-[#000000]">
                          {customerPhone || "-"}
                        </span>
                      </div>

                      {/* Items summary list inside customer details box */}
                      <div className="border-t border-black/10 pt-2.5 mt-2.5">
                        {items.filter((i) => i.name).length === 0 ? (
                          <div className="text-center py-2 text-[10px] text-[#000000] font-semibold italic">
                            No items added yet
                          </div>
                        ) : (
                          <div className="max-h-24 overflow-y-auto space-y-1.5 scrollbar-thin pr-1">
                            {items
                              .filter((i) => i.name)
                              .map((item) => (
                                <div
                                  key={item.id}
                                  className="flex justify-between items-center text-[10px]"
                                >
                                  <span className="text-[#000000] font-semibold">
                                    {item.qty}x {item.name}
                                  </span>
                                  <span className="font-bold text-[var(--accent)]">
                                    ₹
                                    {(item.price * item.qty).toLocaleString(
                                      undefined,
                                      { minimumFractionDigits: 2 },
                                    )}
                                  </span>
                                </div>
                              ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Discounts section */}
                    <div className="space-y-4 pt-1">
                      {/* Manual Discount */}
                      <div>
                        <label className="block text-[10px] font-bold text-[#000000] uppercase tracking-[0.1em] mb-1.5">
                          Manual Discount
                        </label>
                        <div className="flex gap-2">
                          <select
                            value={discountType}
                            onChange={(e) => {
                              setDiscountType(
                                e.target.value as "fixed" | "percent",
                              );
                              setSelectedCoupon("none");
                            }}
                            className="bg-white border border-black/10 text-[#000000] rounded-lg px-3 py-2 text-xs font-bold focus:outline-none focus:border-[var(--accent)] cursor-pointer"
                          >
                            <option value="fixed">₹</option>
                            <option value="percent">%</option>
                          </select>
                          <input
                            type="number"
                            className="flex-1 text-right bg-white border border-black/10 rounded-lg px-3 py-2 text-xs font-bold text-[#000000] placeholder:text-[#000000] focus:outline-none focus:border-[var(--accent)] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none min-w-0"
                            value={discountValue || ""}
                            onWheel={(e) => e.currentTarget.blur()}
                            onChange={(e) => {
                              setDiscountValue(parseFloat(e.target.value) || 0);
                              setSelectedCoupon("none");
                            }}
                            placeholder="0"
                          />
                        </div>
                      </div>

                      {/* Subtotal & Delivery Breakdown */}
                      <div className="space-y-2.5 pt-2 border-t border-black/10">
                        <div className="flex justify-between items-center text-xs font-semibold">
                          <span className="text-[#000000]">
                            Subtotal (
                            {items
                              .filter((i) => i.name)
                              .reduce((sum, i) => sum + i.qty, 0)}{" "}
                            items){applyGST && <span className="text-[9px] font-bold text-[var(--accent-strong)] uppercase"> excl. GST</span>}
                          </span>
                          <span className="font-bold text-[#000000]">
                            ₹
                            {subtotal.toLocaleString(undefined, {
                              minimumFractionDigits: 2,
                            })}
                          </span>
                        </div>

                        <div className="flex justify-between items-center text-xs font-semibold">
                          <span className="text-[#000000]">Delivery</span>
                          <input
                            type="number"
                            className="w-20 text-right bg-white border border-black/10 rounded-lg px-2.5 py-1.5 text-xs font-bold text-[#000000] placeholder:text-[#000000] focus:outline-none focus:border-[var(--accent)]"
                            value={deliveryFee || ""}
                            onWheel={(e) => e.currentTarget.blur()}
                            onChange={(e) =>
                              setDeliveryFee(parseFloat(e.target.value) || 0)
                            }
                            placeholder="0"
                          />
                        </div>

                        {/* Bill Type: GST Invoice vs Non-GST Bill */}
                        <div className="pt-2 space-y-2.5">
                          <div className="flex items-center bg-[#FFFFFF] border border-black/10 rounded-full p-1 w-full">
                            <button
                              type="button"
                              onClick={() => setGstBill(false)}
                              className={`flex-1 py-1.5 rounded-full text-[10px] font-bold tracking-wider uppercase transition-all cursor-pointer ${!applyGST ? "bg-[#111827] text-white shadow-sm" : "text-[#000000]"}`}
                            >
                              Non-GST Bill
                            </button>
                            <button
                              type="button"
                              onClick={() => setGstBill(true)}
                              className={`flex-1 py-1.5 rounded-full text-[10px] font-bold tracking-wider uppercase transition-all cursor-pointer ${applyGST ? "bg-[var(--accent)] text-white shadow-sm" : "text-[#000000]"}`}
                            >
                              GST Invoice
                            </button>
                          </div>
                          {applyGST && (
                            <div className="flex justify-between items-center">
                              <span className="text-xs font-bold text-[#000000] uppercase tracking-wider">
                                GST <span className="text-[9px] font-bold text-[var(--accent-strong)]">(+ added)</span>
                              </span>
                              <div className="flex items-center gap-2">
                                <div className="flex items-center gap-1">
                                  <input
                                    type="number"
                                    className="w-14 text-right bg-white border border-black/10 rounded-lg px-2 py-1 text-xs font-bold text-[#000000] focus:outline-none focus:border-[var(--accent)] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                    value={gstPercentage || ""}
                                    onChange={(e) =>
                                      setGstPercentage(
                                        parseFloat(e.target.value) || 0,
                                      )
                                    }
                                    placeholder="%"
                                  />
                                  <span className="text-xs font-bold text-[#000000]">
                                    %
                                  </span>
                                </div>
                                <span className="text-xs font-bold text-[var(--accent)] w-20 text-right">
                                  ₹
                                  {gstAmount.toLocaleString(undefined, {
                                    minimumFractionDigits: 2,
                                  })}
                                </span>
                              </div>
                            </div>
                          )}
                          {applyGST && gstPercentage > 0 && (() => {
                            // Intra-state supply: GST splits equally into CGST + SGST.
                            const halfPct = gstPercentage / 2;
                            const cgst = Math.round((gstAmount / 2) * 100) / 100;
                            const sgst = Math.round((gstAmount - cgst) * 100) / 100;
                            const fmt = (n: number) =>
                              n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                            return (
                              <div className="space-y-1 pl-3 border-l-2 border-black/10">
                                {[
                                  ["CGST", cgst],
                                  ["SGST", sgst],
                                ].map(([label, amt]) => (
                                  <div key={label as string} className="flex justify-between items-center">
                                    <span className="text-[11px] font-semibold text-gray-600 uppercase tracking-wider">
                                      {label} @ {halfPct}%
                                    </span>
                                    <span className="text-[11px] font-bold text-gray-700 w-20 text-right">
                                      ₹{fmt(amt as number)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            );
                          })()}
                        </div>
                      </div>

                      {/* Financial Option — payment method */}
                      <div className="pt-2 space-y-1.5">
                        <span className="block text-[9px] font-bold text-[#000000] uppercase tracking-wider">
                          Financial Option
                        </span>
                        <div className="grid grid-cols-5 gap-1.5">
                          {POS_PAYMENT_MODES.map((mode) => (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => setPaymentMode(mode)}
                              className={`py-1.5 px-1 rounded-lg text-[10px] font-bold tracking-wider uppercase transition-all cursor-pointer border ${
                                paymentMode === mode
                                  ? "bg-[var(--accent)] text-white border-[var(--accent)] shadow-sm"
                                  : "bg-white text-[#000000] border-black/10 hover:border-[var(--accent)]"
                              }`}
                            >
                              {PAYMENT_LABELS[mode]}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Grand Total */}
                      <div className="flex justify-between items-center text-sm font-bold pt-4 border-t border-black/10">
                        <span className="text-[#000000] uppercase tracking-wider">
                          Grand Total
                        </span>
                        <span className="text-xl text-[var(--accent)] font-black">
                          ₹
                          {grandTotal.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                          })}
                        </span>
                      </div>

                      {customerDues.length > 0 && (
                        <div className="border border-[#F59E0B] bg-[#FEF3C7]/50 rounded-xl p-3 space-y-2">
                          <span className="block text-[9px] font-bold text-[#B45309] uppercase tracking-wider">
                            Previous Balance Due
                          </span>
                          {customerDues.map((d) => (
                            <label key={d.id} className="flex items-center gap-2 text-xs font-bold text-[#000000] cursor-pointer">
                              <input
                                type="checkbox"
                                className="w-3.5 h-3.5 accent-[var(--accent)]"
                                checked={paidDues.includes(d.id)}
                                onChange={(e) =>
                                  setPaidDues((prev) =>
                                    e.target.checked ? [...prev, d.id] : prev.filter((x) => x !== d.id),
                                  )
                                }
                              />
                              <span className="flex-1">
                                {d.id}
                                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-200 text-amber-900 text-[8px] font-black uppercase tracking-wider align-middle">
                                  {d.kind} · Pending
                                </span>
                              </span>
                              <span>₹{d.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                            </label>
                          ))}
                          <p className="text-[10px] font-semibold text-[#92400E]">
                            All of these print on the bill. Tick one only if it is paid now; that marks it paid. Unticked ones stay pending.
                          </p>
                          <div className="flex justify-between items-center pt-2 border-t border-[#F59E0B]/50 text-sm font-black text-[#000000] uppercase tracking-wider">
                            <span>To Collect Now</span>
                            <span className="text-xl text-[var(--accent)]">
                              ₹{totalPayable.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                            </span>
                          </div>
                          {carriedTotal > 0 && (
                            <div className="flex justify-between items-center text-xs font-bold text-[#DC2626]">
                              <span>Previous Balance Left Due</span>
                              <span>₹{carriedTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Payment inputs — per selected method */}
                      {paymentMode === "CREDIT" ? (
                        <div className="mt-2 p-3 bg-amber-50 border border-amber-300 rounded-xl space-y-2">
                          <label htmlFor="credit-due" className="block text-[10px] font-bold uppercase tracking-wider text-amber-900">
                            Credit sale — due date <span className="text-red-600">*</span>
                          </label>
                          <input
                            id="credit-due"
                            type="date"
                            min={istDate()}
                            value={creditDueDate}
                            onChange={(e) => setCreditDueDate(e.target.value)}
                            className="w-full bg-white border border-amber-300 rounded-lg px-3 py-2 text-sm font-semibold focus:outline-none focus:border-[var(--accent)]"
                          />
                          <p className="text-[11px] font-medium text-amber-800 leading-tight">
                            This sale is billed on credit. It shows as outstanding until marked paid, and you&apos;ll get an alert when the due date arrives.
                          </p>
                        </div>
                      ) : paymentMode === "SPLIT" ? (
                        (() => {
                          const splitValues: Record<SplitMethod, number> = {
                            CASH: splitCash,
                            GPAY: splitGpay,
                            CARD: splitCard,
                          };
                          const setSplitValue: Record<SplitMethod, (v: number) => void> = {
                            CASH: setSplitCash,
                            GPAY: setSplitGpay,
                            CARD: setSplitCard,
                          };
                          const splitTotal = splitMethods.reduce(
                            (acc, m) => acc + (splitValues[m] || 0),
                            0,
                          );
                          const toggleSplitMethod = (m: SplitMethod) =>
                            setSplitMethods((prev) =>
                              prev.includes(m)
                                ? prev.length > 2
                                  ? prev.filter((x) => x !== m)
                                  : prev // a split always needs at least two methods
                                : SPLIT_METHODS.filter((x) => x === m || prev.includes(x)),
                            );
                          return (
                            <div className="bg-[#FFFFFF]/40 border border-black/10 rounded-xl p-4 mt-2 space-y-3">
                              <div>
                                <span className="block text-[9px] font-bold text-[#000000] uppercase tracking-wider mb-1.5">
                                  Split Between (pick 2 or 3)
                                </span>
                                <div className="grid grid-cols-3 gap-1.5">
                                  {SPLIT_METHODS.map((m) => {
                                    const on = splitMethods.includes(m);
                                    return (
                                      <button
                                        key={m}
                                        type="button"
                                        onClick={() => toggleSplitMethod(m)}
                                        aria-pressed={on}
                                        className={`py-1.5 px-1 rounded-lg text-[10px] font-bold tracking-wider uppercase transition-all cursor-pointer border flex items-center justify-center gap-1 ${
                                          on
                                            ? "bg-[var(--accent-softer)] text-[var(--accent)] border-[var(--accent)]"
                                            : "bg-white text-[#000000]/50 border-black/10 hover:border-[var(--accent)]"
                                        }`}
                                      >
                                        {on && <Check className="w-3 h-3" />}
                                        {PAYMENT_LABELS[m]}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                              <div
                                className={`grid gap-2 ${splitMethods.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}
                              >
                                {splitMethods.map((m) => (
                                  <div key={m}>
                                    <label className="block text-[10px] font-bold text-[#000000] mb-1.5">
                                      {PAYMENT_LABELS[m]} (₹)
                                    </label>
                                    <input
                                      type="number"
                                      className="w-full bg-white border border-black/10 focus:border-[var(--accent)] rounded-lg px-3 py-2 text-base font-bold text-[#000000] placeholder:text-[#000000] focus:outline-none transition-colors"
                                      value={splitValues[m] || ""}
                                      onWheel={(e) => e.currentTarget.blur()}
                                      onChange={(e) => {
                                        const typed = parseFloat(e.target.value) || 0;
                                        setSplitValue[m](typed);
                                        // Auto-fill the balance into the last other box.
                                        const target = [...splitMethods].reverse().find((x) => x !== m);
                                        if (!target) return;
                                        const others = splitMethods
                                          .filter((x) => x !== m && x !== target)
                                          .reduce((acc, x) => acc + (splitValues[x] || 0), 0);
                                        const rest = Math.round((totalPayable - typed - others) * 100) / 100;
                                        setSplitValue[target](Math.max(0, rest));
                                      }}
                                      placeholder="0.00"
                                    />
                                  </div>
                                ))}
                              </div>
                              <div className="flex justify-between items-center text-xs pt-1 border-t border-black/10">
                                <span className="font-bold text-[#000000] uppercase tracking-[0.05em]">
                                  Total Received
                                </span>
                                <span className="font-black text-sm text-[var(--accent)]">
                                  ₹
                                  {splitTotal.toLocaleString(undefined, {
                                    minimumFractionDigits: 2,
                                  })}
                                </span>
                              </div>
                              {splitTotal < totalPayable ? (
                                <div className="flex justify-between items-center text-xs">
                                  <span className="font-bold text-[#000000] uppercase tracking-[0.05em]">
                                    Balance Remaining
                                  </span>
                                  <span className="font-black text-sm text-[#DC2626]">
                                    ₹
                                    {(totalPayable - splitTotal).toLocaleString(undefined, {
                                      minimumFractionDigits: 2,
                                    })}
                                  </span>
                                </div>
                              ) : (
                                <div className="flex justify-between items-center text-xs">
                                  <span className="font-bold text-[#000000] uppercase tracking-[0.05em]">
                                    Change to Return
                                  </span>
                                  <span className="font-black text-sm text-[#00A86B]">
                                    ₹
                                    {(splitTotal - totalPayable).toLocaleString(undefined, {
                                      minimumFractionDigits: 2,
                                    })}
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })()
                      ) : (
                        <div className="bg-[#FFFFFF]/40 border border-black/10 rounded-xl p-4 mt-2">
                          <span className="block text-[9px] font-bold text-[#000000] uppercase tracking-wider mb-0.5">
                            {PAYMENT_LABELS[paymentMode]} Payment
                          </span>
                          <label className="block text-[10px] font-bold text-[#000000] mb-2.5">
                            {paymentMode === "CASH"
                              ? "Amount Received (₹)"
                              : `${PAYMENT_LABELS[paymentMode]} Amount (₹)`}
                          </label>
                          <input
                            type="number"
                            className="w-full bg-white border border-black/10 focus:border-[var(--accent)] rounded-lg px-3 py-2 text-base font-bold text-[#000000] placeholder:text-[#000000] focus:outline-none transition-colors"
                            value={cashReceived || ""}
                            onWheel={(e) => e.currentTarget.blur()}
                            onChange={(e) =>
                              setCashReceived(parseFloat(e.target.value) || 0)
                            }
                            placeholder="0.00"
                          />
                        </div>
                      )}

                      {/* Change Return — cash only */}
                      {paymentMode === "CASH" && cashReceived > 0 && (
                        <div className="flex justify-between items-center bg-white border border-black/10 rounded-lg p-3 text-xs">
                          <span className="font-bold text-[#000000] uppercase tracking-[0.05em]">
                            Change Return
                          </span>
                          <span
                            className={`font-black text-sm ${cashReceived >= totalPayable ? "text-[#00A86B]" : "text-[#27272A]"}`}
                          >
                            ₹
                            {Math.max(
                              0,
                              cashReceived - totalPayable,
                            ).toLocaleString(undefined, {
                              minimumFractionDigits: 2,
                            })}
                          </span>
                        </div>
                      )}

                      {/* Complete Sale — saves the order to the database */}
                      <button
                        onClick={() => completeSale()}
                        disabled={isSubmittingOrder}
                        className={`w-full mt-2 bg-[var(--accent)] hover:bg-[#27272A] text-white py-3 rounded-lg font-black text-[11px] uppercase tracking-[0.1em] flex items-center justify-center gap-2 transition-all active:scale-[0.98] shadow-[0_4px_14px_rgba(63,63,70,0.35)] ${
                          isSubmittingOrder
                            ? "opacity-60 cursor-not-allowed"
                            : "cursor-pointer"
                        }`}
                      >
                        {isSubmittingOrder ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Processing Sale...</span>
                          </>
                        ) : (
                          <>
                            <Check className="w-4 h-4" />
                            <span>Complete Sale</span>
                          </>
                        )}
                      </button>

                      {/* Save as Advance Order — partial payment hold, not counted as revenue */}
                      <button
                        onClick={openAdvanceSaveModal}
                        disabled={isSubmittingOrder}
                        className={`w-full mt-2 bg-white border-2 border-[#F59E0B] hover:bg-[#FEF3C7] text-[#B45309] py-3 rounded-lg font-black text-[10px] uppercase tracking-[0.1em] flex items-center justify-center gap-2 transition-all active:scale-[0.98] ${
                          isSubmittingOrder ? "opacity-60 cursor-not-allowed" : "cursor-pointer"
                        }`}
                      >
                        <Clock className="w-4 h-4" />
                        <span>Save as Advance Order</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

        {/* ── Save-as-Advance modal (opens from billing) ─────────── */}
        {showAdvanceSaveModal && (
          <div className="fixed inset-0 z-[400] flex items-center justify-center p-3 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-5 animate-in zoom-in-95 duration-200">
              <div className="flex justify-between items-center pb-3 border-b border-black/10">
                <div>
                  <h3 className="text-lg font-black text-[#000000] tracking-tight">Save as Advance Order</h3>
                  <p className="text-[10px] font-bold text-[#B45309] mt-0.5 uppercase tracking-wider">Not counted as revenue until fully paid</p>
                </div>
                <button onClick={() => setShowAdvanceSaveModal(false)} className="text-black hover:bg-black/5 w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="mt-4 space-y-4">
                <div className="bg-[#FEF3C7] border border-[#F59E0B]/40 rounded-lg p-3">
                  <div className="flex justify-between text-[10px] font-bold text-[#78350F] uppercase tracking-wider">
                    <span>Order Total</span>
                    <span>₹{grandTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-[#000000] uppercase tracking-wider mb-1.5">Deposit Amount (₹) *</label>
                  <input
                    type="number"
                    value={advDeposit}
                    onChange={(e) => setAdvDeposit(e.target.value === "" ? "" : parseFloat(e.target.value))}
                    onWheel={(e) => e.currentTarget.blur()}
                    className="w-full bg-white border border-black/15 focus:border-[#F59E0B] rounded-lg px-3 py-2.5 text-sm font-bold text-black focus:outline-none"
                    placeholder="0.00"
                    autoFocus
                  />
                  {typeof advDeposit === "number" && advDeposit > 0 && (
                    <p className="mt-1.5 text-[10px] font-bold text-[var(--accent-strong)]">
                      Balance due: ₹{Math.max(0, grandTotal - Number(advDeposit)).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-[#000000] uppercase tracking-wider mb-1.5">Deposit Payment Mode</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {ORDER_PAYMENT_MODES.map((mode) => (
                      <button
                        key={mode}
                        onClick={() => setAdvDepositPaymentMode(mode)}
                        className={`py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider border transition-all cursor-pointer ${
                          advDepositPaymentMode === mode ? "bg-[var(--accent)] text-white border-[var(--accent)]" : "bg-white text-black border-black/10 hover:border-[var(--accent)]"
                        }`}
                      >
                        {PAYMENT_LABELS[mode]}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-[#000000] uppercase tracking-wider mb-1.5">Due Date</label>
                  <input
                    type="date"
                    value={advDeliveryDate}
                    onChange={(e) => setAdvDeliveryDate(e.target.value)}
                    className="w-full bg-white border border-black/15 focus:border-[#F59E0B] rounded-lg px-3 py-2 text-sm font-bold text-black focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-[#000000] uppercase tracking-wider mb-1.5">Notes (Optional)</label>
                  <textarea
                    value={advNotes}
                    onChange={(e) => setAdvNotes(e.target.value)}
                    className="w-full bg-white border border-black/15 focus:border-[#F59E0B] rounded-lg px-3 py-2 text-sm text-black focus:outline-none min-h-[60px] resize-none"
                    placeholder="e.g. Colour preference, follow-up needed..."
                  />
                </div>

                <button
                  onClick={saveAdvanceOrder}
                  disabled={isSavingAdvance}
                  className={`w-full py-3 rounded-lg font-black text-[11px] uppercase tracking-[0.1em] flex items-center justify-center gap-2 bg-[#F59E0B] hover:bg-[#D97706] text-white shadow-md transition-all ${
                    isSavingAdvance ? "opacity-60 cursor-not-allowed" : "cursor-pointer"
                  }`}
                >
                  {isSavingAdvance ? (<><Loader2 className="w-4 h-4 animate-spin" /><span>Saving...</span></>) : (<><Clock className="w-4 h-4" /><span>Confirm Advance Order</span></>)}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── Advance Order VIEW / RECEIVE-BALANCE dialog ────────── */}
        {selectedAdvance && advanceViewMode && (
          <div className="fixed inset-0 z-[400] flex items-center justify-center p-3 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-5 max-h-[92vh] overflow-y-auto animate-in zoom-in-95 duration-200">
              <div className="flex justify-between items-center pb-3 border-b border-black/10">
                <div>
                  <p className="text-[11px] font-mono font-bold text-[var(--accent)]">{selectedAdvance.id}</p>
                  <h3 className="text-lg font-black text-[#000000] tracking-tight">
                    {advanceViewMode === "receive" ? "Receive Remaining Payment" : "Advance Order Details"}
                  </h3>
                </div>
                <button onClick={closeAdvanceDialog} className="text-black hover:bg-black/5 w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Customer + Items summary (both modes) */}
              <div className="mt-4 space-y-3">
                <div className="bg-[#F9FAFB] border border-black/10 rounded-lg p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent-strong)]">Customer</p>
                  <p className="text-sm font-black text-black">{selectedAdvance.customer_name}</p>
                  <p className="text-[11px] font-bold text-[var(--accent-strong)]">{selectedAdvance.customer_phone}</p>
                  {selectedAdvance.customer_address && (
                    <p className="text-[11px] text-[var(--accent-strong)] mt-0.5">{selectedAdvance.customer_address}</p>
                  )}
                </div>

                <div className="border border-black/10 rounded-lg divide-y divide-black/5">
                  {selectedAdvance.items.map((it) => (
                    <div key={it.id} className="flex justify-between items-center p-2.5 text-xs">
                      <div>
                        <p className="font-bold text-black">{it.snapshot_name}</p>
                        <p className="text-[10px] text-[var(--accent-strong)]">Qty: {it.quantity} × ₹{Number(it.snapshot_price).toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
                      </div>
                      <p className="font-black text-black">₹{(Number(it.snapshot_price) * it.quantity).toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
                    </div>
                  ))}
                </div>

                {(() => {
                  const c = advanceCharges(selectedAdvance);
                  const money = (n: number) =>
                    n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                  if (c.discountAmount <= 0 && c.gstAmount <= 0 && c.deliveryFee <= 0) return null;
                  return (
                    <div className="border border-black/10 rounded-lg p-3 space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="font-semibold text-black/60">Subtotal</span>
                        <span className="font-bold text-black">₹{money(c.subtotal)}</span>
                      </div>
                      {c.discountAmount > 0 && (
                        <div className="flex justify-between text-[#15803D]">
                          <span className="font-semibold">
                            Discount{c.discountType === "PERCENT" ? ` (${c.discountValue}%)` : ""}
                          </span>
                          <span className="font-bold">− ₹{money(c.discountAmount)}</span>
                        </div>
                      )}
                      {c.gstAmount > 0 && (
                        <div className="flex justify-between">
                          <span className="font-semibold text-black/60">GST ({c.gstPercentage}%)</span>
                          <span className="font-bold text-black">+ ₹{money(c.gstAmount)}</span>
                        </div>
                      )}
                      {c.deliveryFee > 0 && (
                        <div className="flex justify-between">
                          <span className="font-semibold text-black/60">Delivery</span>
                          <span className="font-bold text-black">+ ₹{money(c.deliveryFee)}</span>
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="bg-[#F4F4F5] border border-black/10 rounded-lg p-2.5">
                    <p className="text-[9px] font-bold text-[var(--accent-strong)] uppercase tracking-wider">Total</p>
                    <p className="text-sm font-black text-black">₹{Number(selectedAdvance.total_amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="bg-[#DCFCE7] border border-[#16A34A]/30 rounded-lg p-2.5">
                    <p className="text-[9px] font-bold text-[#166534] uppercase tracking-wider">Paid</p>
                    <p className="text-sm font-black text-[#166534]">₹{Number(selectedAdvance.deposit_amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="bg-[#FEE2E2] border border-[#DC2626]/30 rounded-lg p-2.5">
                    <p className="text-[9px] font-bold text-[#991B1B] uppercase tracking-wider">Balance</p>
                    <p className="text-sm font-black text-[#991B1B]">₹{balanceRemaining(selectedAdvance).toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
                  </div>
                </div>

                {selectedAdvance.delivery_date && (
                  <p className="text-[11px] font-bold text-[var(--accent-strong)]"><Calendar className="w-3 h-3 inline mr-1" />Due: {new Date(selectedAdvance.delivery_date).toLocaleDateString()}</p>
                )}
                {selectedAdvance.notes && (
                  <div className="bg-[#FEF9C3] border border-[#EAB308]/30 rounded-lg p-2.5 text-[11px] text-[#78350F]">
                    <span className="font-bold">Notes: </span>{selectedAdvance.notes}
                  </div>
                )}

                {/* Print / Share the advance receipt (view mode) */}
                {advanceViewMode === "view" && (
                  <div className="pt-3 border-t border-black/10 grid grid-cols-2 gap-2">
                    <button
                      onClick={() => printAdvanceReceipt(selectedAdvance.id)}
                      className="bg-white border border-gray-300 hover:bg-gray-50 text-black py-2.5 px-3 rounded-lg font-bold text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5 text-[var(--accent)]" />
                      Print Receipt
                    </button>
                    <button
                      onClick={() =>
                        shareAdvanceReceiptWhatsApp({
                          id: selectedAdvance.id,
                          customerName: selectedAdvance.customer_name || "Guest",
                          customerPhone: selectedAdvance.customer_phone,
                          total: Number(selectedAdvance.total_amount) || 0,
                          deposit: Number(selectedAdvance.deposit_amount) || 0,
                          balance: balanceRemaining(selectedAdvance),
                        })
                      }
                      className="bg-[#10B981] hover:bg-[#059669] text-white py-2.5 px-3 rounded-lg font-bold text-[10px] uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 0 0-.57-.012c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z" />
                      </svg>
                      Share Receipt
                    </button>
                  </div>
                )}

                {/* Receive-payment specific fields */}
                {advanceViewMode === "receive" && selectedAdvance.status !== "COMPLETED" && selectedAdvance.status !== "CANCELLED" && (
                  <div className="pt-3 border-t border-black/10 space-y-3">
                    <div>
                      <label className="block text-[10px] font-bold text-[#000000] uppercase tracking-wider mb-1.5">Manual Discount</label>
                      <div className="flex gap-2">
                        <select
                          value={receiveDiscountType}
                          onChange={(e) => setReceiveDiscountType(e.target.value as "FIXED" | "PERCENT")}
                          className="bg-white border border-black/15 rounded-lg px-2 py-2 text-xs font-bold focus:outline-none"
                        >
                          <option value="FIXED">₹</option>
                          <option value="PERCENT">%</option>
                        </select>
                        <input
                          type="number"
                          value={receiveDiscountValue}
                          onChange={(e) => setReceiveDiscountValue(e.target.value === "" ? "" : parseFloat(e.target.value))}
                          onWheel={(e) => e.currentTarget.blur()}
                          className="flex-1 bg-white border border-black/15 focus:border-[var(--accent)] rounded-lg px-3 py-2 text-sm font-bold focus:outline-none"
                          placeholder="0"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-[#000000] uppercase tracking-wider mb-1.5">Payment Method</label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {ORDER_PAYMENT_MODES.map((mode) => (
                          <button
                            key={mode}
                            onClick={() => setReceivePaymentMode(mode)}
                            className={`py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider border transition-all cursor-pointer ${
                              receivePaymentMode === mode ? "bg-[var(--accent)] text-white border-[var(--accent)]" : "bg-white text-black border-black/10 hover:border-[var(--accent)]"
                            }`}
                          >
                            {PAYMENT_LABELS[mode]}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="bg-[#DCFCE7] border border-[#16A34A]/40 rounded-lg p-3 text-center">
                      <p className="text-[10px] font-bold text-[#166534] uppercase tracking-wider">Final Amount to Collect</p>
                      <p className="text-2xl font-black text-[#166534]">₹{receiveBalanceFinalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
                    </div>

                    <p className="text-[10px] font-bold text-[#78350F] bg-[#FEF3C7] border border-[#F59E0B]/30 rounded-lg p-2.5">
                      Confirmation marks the order Completed, creates one official invoice, and recognizes the full ₹{Number(selectedAdvance.total_amount - receiveBalanceDiscountAmount).toLocaleString(undefined, { minimumFractionDigits: 2 })} as revenue.
                    </p>

                    <button
                      onClick={confirmReceiveBalance}
                      disabled={isFinalizing}
                      className={`w-full py-3 rounded-lg font-black text-[11px] uppercase tracking-[0.1em] flex items-center justify-center gap-2 bg-[#10B981] hover:bg-[#059669] text-white shadow-md transition-all ${
                        isFinalizing ? "opacity-60 cursor-not-allowed" : "cursor-pointer"
                      }`}
                    >
                      {isFinalizing ? (<><Loader2 className="w-4 h-4 animate-spin" /><span>Finalizing...</span></>) : (<><Check className="w-4 h-4" /><span>Confirm Final Payment</span></>)}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {canSee("credits") && activeTab === "credits" && (
          <OutstandingCredits
            bills={orders.filter((o) => o.creditDueDate)}
            isStaff={role === "staff"}
            onView={(id) => setSelectedOrder(orders.find((o) => o.id === id) ?? null)}
            onViewInvoice={(id) => setActiveInvoiceId(id)}
            onPrint={(id) => setPrintModalData({ id, type: "invoice" })}
            onDelete={handleDeleteOrder}
            onChanged={fetchData}
            onSettled={(id, mode, split) => {
              const bill = orders.find((o) => o.id === id);
              if (!bill) return;
              // The same "Bill Generated" popup as a normal sale, now showing how it was paid.
              setCompletedBillData({
                ...bill,
                paymentMode: mode,
                cashReceived: bill.grandTotal,
                splitCash: split.cash,
                splitGpay: split.gpay,
                splitCard: split.card,
                creditPaidAt: new Date().toISOString(),
              } as any);
            }}
          />
        )}

        {/* ── Advance Orders tab ─────────────────────────────────── */}
        {canSee("advance") && activeTab === "advance" && (() => {
          const inRange = advanceOrders.filter((a) =>
            isDateInPeriod(a.created_at, advPeriod, advStartDate, advEndDate),
          );
          const has = (v: string, q: string) => !q.trim() || (v || "").toLowerCase().includes(q.trim().toLowerCase());
          const shown = inRange.filter(
            (a) =>
              (advStatusFilter === "ALL" || a.status === advStatusFilter) &&
              has(a.id, advSearchQuery) &&
              has(a.customer_name, advSearchName) &&
              has(a.customer_phone, advSearchPhone),
          );
          const isOpen = (a: AdvanceOrderWithRelations) => a.status === "PENDING" || a.status === "READY";
          const outstanding = inRange.filter(isOpen).reduce((t, a) => t + balanceRemaining(a), 0);
          const ready = inRange.filter((a) => a.status === "READY").length;
          const completed = inRange.filter((a) => a.status === "COMPLETED").length;
          const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
          const statusStyle: Record<AdvanceOrderStatus, string> = {
            PENDING: "bg-amber-500/10 text-amber-700",
            READY: "bg-sky-500/10 text-sky-700",
            COMPLETED: "bg-[#10B981]/10 text-[#10B981]",
            CANCELLED: "bg-black/5 text-black/50",
          };
          const iconBtn = "w-8 h-8 rounded-md flex items-center justify-center hover:brightness-95 transition-colors cursor-pointer shrink-0";
          const filtering = advStatusFilter !== "ALL" || advSearchQuery || advSearchName || advSearchPhone;
          return (
          <div className="flex-1 flex flex-col max-w-[1400px] mx-auto w-full pb-8 pr-2 animate-in fade-in duration-300">
            {/* Header — same layout as Order History */}
            <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 mb-6">
              <div>
                <h2 className="text-[28px] font-black text-[#000000] tracking-tight whitespace-nowrap">Advance Orders</h2>
                <p className="text-xs text-[#000000] font-semibold mt-1 whitespace-nowrap">Manage deposits and collect balances</p>
              </div>
              <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto">
                <div className="flex flex-wrap items-center bg-[#FFFFFF] border border-black/10 rounded-xl p-1 gap-1 max-w-full">
                  <span className="text-[9px] font-bold text-[#000000] uppercase tracking-wider px-2">Period:</span>
                  {(["all", "today", "week", "month", "year"] as const).map((p) => (
                    <button
                      key={p}
                      onClick={() => {
                        setAdvPeriod(p);
                        setAdvStartDate("");
                        setAdvEndDate("");
                      }}
                      className={`px-3 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all cursor-pointer ${
                        advPeriod === p ? "bg-[var(--accent)] text-[var(--accent-on)] shadow-sm" : "text-[#000000] hover:bg-[#000000]/5"
                      }`}
                    >
                      {p === "all" ? "All Time" : p === "today" ? "Today" : p === "week" ? "This Week" : p === "month" ? "This Month" : "This Year"}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center border rounded-xl px-3 py-1.5 gap-2 shadow-sm bg-white border-black/10 min-w-0">
                  <div className="flex items-center gap-1">
                    <span className="text-[9px] font-bold uppercase tracking-wider text-[#000000]">From:</span>
                    <input
                      type="date"
                      value={advStartDate}
                      onChange={(e) => {
                        setAdvPeriod("custom");
                        setAdvStartDate(e.target.value);
                      }}
                      className="text-xs font-bold bg-transparent border-none outline-none focus:ring-0 cursor-pointer text-[#000000] w-[115px]"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-[9px] font-bold uppercase tracking-wider text-[#000000]">To:</span>
                    <input
                      type="date"
                      value={advEndDate}
                      onChange={(e) => {
                        setAdvPeriod("custom");
                        setAdvEndDate(e.target.value);
                      }}
                      className="text-xs font-bold bg-transparent border-none outline-none focus:ring-0 cursor-pointer text-[#000000] w-[115px]"
                    />
                  </div>
                </div>
                <button
                  onClick={() => exportAdvanceCSV(shown)}
                  className="flex items-center gap-1.5 px-4 py-2 border-2 border-[var(--accent)] bg-transparent text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-on)] rounded-xl text-xs font-black uppercase tracking-wider transition-all duration-200 cursor-pointer shadow-sm"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
              </div>
            </div>

            {/* Stat cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
              {[
                { label: "Outstanding Balance", value: money(outstanding), icon: <IndianRupee className="w-5 h-5 text-[#DC2626]" />, tone: "bg-[#FEE2E2]" },
                { label: "Ready For Collection", value: String(ready), icon: <Package className="w-5 h-5 text-[#2563EB]" />, tone: "bg-[#DBEAFE]" },
                { label: "Completed Deposits", value: String(completed), icon: <CheckCircle2 className="w-5 h-5 text-[#16A34A]" />, tone: "bg-[#DCFCE7]" },
              ].map((s) => (
                <div key={s.label} className="bg-white border border-black/10 rounded-xl p-4 shadow-sm flex justify-between items-center">
                  <div>
                    <p className="text-[10px] font-bold text-[var(--accent-strong)] uppercase tracking-wider">{s.label}</p>
                    <p className="text-xl font-black text-black tabular-nums">{s.value}</p>
                  </div>
                  <span className={`w-10 h-10 rounded-lg flex items-center justify-center ${s.tone}`}>{s.icon}</span>
                </div>
              ))}
            </div>

            {/* Search and filters — same as Order History */}
            <div className="bg-white border-2 border-black/10 rounded-xl p-4 mb-6 shadow-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 w-full">
                <div>
                  <label htmlFor="adv-q-id" className="block text-[9px] font-bold text-[#000000] uppercase tracking-wider mb-1">Search Deposit ID</label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#000000] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input id="adv-q-id" type="text" placeholder="e.g. DEP-..." value={advSearchQuery} onChange={(e) => setAdvSearchQuery(e.target.value)} className="w-full bg-[#FFFFFF]/30 border border-black/10 focus:border-[var(--accent)] rounded-lg pl-8 pr-3 py-1.5 text-xs font-semibold text-[#000000] focus:outline-none" />
                  </div>
                </div>
                <div>
                  <label htmlFor="adv-q-name" className="block text-[9px] font-bold text-[#000000] uppercase tracking-wider mb-1">Customer Name</label>
                  <input id="adv-q-name" type="text" placeholder="Search name..." value={advSearchName} onChange={(e) => setAdvSearchName(e.target.value)} className="w-full bg-[#FFFFFF]/30 border border-black/10 focus:border-[var(--accent)] rounded-lg px-3 py-1.5 text-xs font-semibold text-[#000000] focus:outline-none" />
                </div>
                <div>
                  <label htmlFor="adv-q-phone" className="block text-[9px] font-bold text-[#000000] uppercase tracking-wider mb-1">Customer Phone</label>
                  <input id="adv-q-phone" type="text" placeholder="Search phone..." value={advSearchPhone} onChange={(e) => setAdvSearchPhone(e.target.value)} className="w-full bg-[#FFFFFF]/30 border border-black/10 focus:border-[var(--accent)] rounded-lg px-3 py-1.5 text-xs font-semibold text-[#000000] focus:outline-none" />
                </div>
                <div>
                  <label htmlFor="adv-q-status" className="block text-[9px] font-bold text-[#000000] uppercase tracking-wider mb-1">Order Status</label>
                  <select id="adv-q-status" value={advStatusFilter} onChange={(e) => setAdvStatusFilter(e.target.value as "ALL" | AdvanceOrderStatus)} className="w-full bg-[#FFFFFF]/30 border border-black/10 focus:border-[var(--accent)] rounded-lg px-3 py-1.5 text-xs font-bold text-[#000000] focus:outline-none cursor-pointer">
                    <option value="ALL">All Statuses</option>
                    <option value="PENDING">Pending</option>
                    <option value="READY">Ready</option>
                    <option value="COMPLETED">Completed</option>
                    <option value="CANCELLED">Cancelled</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Table */}
            <div className="bg-[#FFFFFF] border-2 border-black/10 rounded-xl shadow-sm overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#FFFFFF] border-b border-black/10">
                    {["Deposit ID", "Date & Time", "Customer Name", "Mobile Number", "Total Due", "Due Date"].map((h) => (
                      <th key={h} className="px-3 py-4 text-[10px] font-bold text-[#000000] uppercase tracking-widest whitespace-nowrap">{h}</th>
                    ))}
                    <th className="px-3 py-4 text-[10px] font-bold text-[#000000] uppercase tracking-widest text-right">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-10 text-center text-sm font-semibold text-black/45">
                        No advance orders {filtering ? "match these filters" : "yet — use \u201cSave as Advance Order\u201d on the billing panel"}.
                      </td>
                    </tr>
                  ) : (
                    shown.map((a) => {
                      const open = isOpen(a);
                      const busy = advBusyId === a.id;
                      const created = new Date(a.created_at);
                      return (
                        <tr key={a.id} className="border-b border-black/5 hover:bg-[var(--accent-softer)] transition-colors">
                          <td className="px-3 py-4 text-xs font-semibold text-[#000000] whitespace-nowrap">{a.id}</td>
                          <td className="px-3 py-4 text-xs font-bold text-[#000000] whitespace-nowrap">
                            {created.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" })}
                            <span className="block text-[10px] font-semibold text-black/60">
                              {created.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}
                            </span>
                          </td>
                          <td className="px-3 py-4 text-xs font-bold text-[#000000]">{a.customer_name}</td>
                          <td className="px-3 py-4 text-xs font-mono font-bold text-[#000000]">{a.customer_phone || "-"}</td>
                          <td className="px-3 py-4 whitespace-nowrap">
                            <p className="text-sm font-black text-[var(--accent)]">{money(Number(a.total_amount))}</p>
                            <p className="text-[10px] font-semibold text-emerald-700">Paid {money(Number(a.status === "COMPLETED" ? a.total_amount : a.deposit_amount))}</p>
                            {a.status !== "COMPLETED" && (
                              <p className="text-[10px] font-semibold text-red-600">Balance {money(open ? balanceRemaining(a) : 0)}</p>
                            )}
                          </td>
                          <td className="px-3 py-4 whitespace-nowrap">
                            <input
                              type="date"
                              value={a.delivery_date ? a.delivery_date.slice(0, 10) : ""}
                              disabled={busy}
                              title="Change due date"
                              aria-label={`Due date for ${a.id}`}
                              onChange={(e) => {
                                const v = e.target.value || null;
                                updateAdvance(a, () => setAdvanceDeliveryDate(a.id, v));
                              }}
                              className="w-[124px] bg-white border border-black/10 hover:border-[var(--accent)] focus:border-[var(--accent)] rounded-lg px-2 py-1 text-xs font-bold text-[var(--accent-strong)] outline-none cursor-pointer disabled:opacity-50"
                            />
                          </td>
                          <td className="px-3 py-4">
                            <div className="flex items-center justify-end gap-2 mb-1.5">
                              {a.finalized_order_id && (
                                <button
                                  onClick={() => setActiveInvoiceId(a.finalized_order_id)}
                                  title="Open final invoice"
                                  className="text-[9px] font-semibold text-black/50 hover:underline whitespace-nowrap cursor-pointer"
                                >
                                  {a.finalized_order_id}
                                </button>
                              )}
                              {open ? (
                                <select
                                  value={a.status}
                                  disabled={busy}
                                  title="Change status"
                                  aria-label={`Status of ${a.id}`}
                                  onChange={(e) => changeAdvanceStatus(a, e.target.value)}
                                  className={`pl-3 pr-1 py-1 rounded text-[10px] font-bold uppercase tracking-wider border-0 outline-none cursor-pointer disabled:opacity-50 ${statusStyle[a.status]}`}
                                >
                                  <option value="PENDING">Pending</option>
                                  <option value="READY">Ready</option>
                                  <option value="COMPLETED">Completed</option>
                                  <option value="CANCELLED">Cancelled</option>
                                </select>
                              ) : (
                                <span className={`inline-block px-3 py-1 rounded text-[10px] font-bold uppercase tracking-wider whitespace-nowrap ${statusStyle[a.status]}`}>{a.status}</span>
                              )}
                            </div>
                            <div className="flex flex-nowrap items-center justify-end gap-1.5">
                              <button
                                onClick={() =>
                                  shareAdvanceReceiptWhatsApp({
                                    id: a.id,
                                    customerName: a.customer_name,
                                    customerPhone: a.customer_phone,
                                    total: Number(a.total_amount),
                                    deposit: Number(a.deposit_amount),
                                    balance: balanceRemaining(a),
                                  })
                                }
                                title="Send on WhatsApp"
                                aria-label="Send on WhatsApp"
                                className={`${iconBtn} bg-emerald-50 text-emerald-700`}
                              >
                                <MessageCircle className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => setActiveAdvanceBillId(a.id)}
                                title={a.status === "COMPLETED" ? "Open advance order bill" : "Open advance receipt"}
                                aria-label="Open receipt"
                                className={`${iconBtn} bg-[var(--accent-wash)] text-[var(--accent-strong)]`}
                              >
                                <FileText className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => setPrintModalData({ id: a.id, type: "advance" })}
                                title="Print"
                                aria-label="Print"
                                className={`${iconBtn} bg-black/5 text-black/70`}
                              >
                                <Printer className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => openAdvanceView(a)}
                                title="View details"
                                aria-label="View details"
                                className={`${iconBtn} bg-black/5 text-black/70`}
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              {open && (
                                <button
                                  onClick={() => openReceiveBalance(a)}
                                  title="Receive balance"
                                  aria-label="Receive balance"
                                  className={`${iconBtn} bg-emerald-100 text-emerald-800`}
                                >
                                  <IndianRupee className="w-4 h-4" />
                                </button>
                              )}
                              {role === "admin" && (
                                <button
                                  onClick={() => doDeleteAdvance(a)}
                                  title="Delete"
                                  aria-label="Delete"
                                  className={`${iconBtn} bg-red-50 text-red-600`}
                                >
                                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
          );
        })()}

        {canSee("orders") && activeTab === "orders" && (
          <div className="flex-1 flex flex-col max-w-[1400px] mx-auto w-full pb-8 pr-2 animate-in fade-in duration-300">
            {/* Header Panel */}
            <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 mb-6">
              <div>
                <h2 className="text-[28px] font-black text-[#000000] tracking-tight">
                  Order History
                </h2>
                <p className="text-xs text-[#000000] font-semibold mt-1">
                  Manage and track past invoices
                </p>
              </div>

              {orders.length > 0 && (
                <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto">
                  <div className="flex flex-wrap items-center bg-[#FFFFFF] border border-black/10 rounded-xl p-1 gap-1 max-w-full">
                    <span className="text-[9px] font-bold text-[#000000] uppercase tracking-wider px-2">
                      Period:
                    </span>
                    {(["all", "today", "week", "month", "year"] as const).map(
                      (p) => {
                        const displayLabel =
                          p === "all"
                            ? "All Time"
                            : p === "today"
                              ? "Today"
                              : p === "week"
                                ? "This Week"
                                : p === "month"
                                  ? "This Month"
                                  : "This Year";
                        const isActive = historyPeriod === p;
                        return (
                          <button
                            key={p}
                            onClick={() => {
                              setHistoryPeriod(p);
                              setHistoryStartDate("");
                              setHistoryEndDate("");
                            }}
                            className={`px-3 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all cursor-pointer ${
                              isActive
                                ? "bg-[var(--accent)] text-[#FFFFFF] shadow-sm"
                                : "text-[#000000] hover:bg-[#000000]/50"
                            }`}
                          >
                            {displayLabel}
                          </button>
                        );
                      },
                    )}
                  </div>

                  <div className="flex flex-wrap items-center border rounded-xl px-3 py-1.5 gap-2 shadow-sm bg-white border-black/10 min-w-0">
                    <div className="flex items-center gap-1">
                      <span className="text-[9px] font-bold uppercase tracking-wider text-[#000000]">
                        From:
                      </span>
                      <input
                        type="date"
                        value={historyStartDate}
                        onChange={(e) => {
                          setHistoryPeriod("custom");
                          setHistoryStartDate(e.target.value);
                        }}
                        className="text-xs font-bold bg-transparent border-none outline-none focus:ring-0 cursor-pointer text-[#000000] w-[115px]"
                      />
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="text-[9px] font-bold uppercase tracking-wider text-[#000000]">
                        To:
                      </span>
                      <input
                        type="date"
                        value={historyEndDate}
                        onChange={(e) => {
                          setHistoryPeriod("custom");
                          setHistoryEndDate(e.target.value);
                        }}
                        className="text-xs font-bold bg-transparent border-none outline-none focus:ring-0 cursor-pointer text-[#000000] w-[115px]"
                      />
                    </div>
                  </div>

                  <button
                    onClick={handleExportCSV}
                    className="flex items-center gap-1.5 px-4 py-2 border-2 border-[var(--accent)] bg-transparent text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[#FFFFFF] rounded-xl text-xs font-black uppercase tracking-wider transition-all duration-200 cursor-pointer shadow-sm"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export CSV
                  </button>
                </div>
              )}
            </div>

            {orders.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center border-2 border-dashed border-black/10 rounded-xl bg-[#FFFFFF] py-12">
                <p className="text-[#000000] font-medium">
                  No past transactions yet.
                </p>
              </div>
            ) : (
              <>
                {/* Search and Filters Bar */}
                <div className="bg-white border-2 border-black/10 rounded-xl p-4 mb-6 shadow-sm flex flex-wrap gap-4 items-center justify-between">
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3 w-full">
                    <div>
                      <label className="block text-[9px] font-bold text-[#000000] uppercase tracking-wider mb-1">
                        Search Order ID
                      </label>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-[#000000] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          placeholder="e.g. INV-..."
                          className="w-full bg-[#FFFFFF]/30 border border-black/10 focus:border-[var(--accent)] rounded-lg pl-8 pr-3 py-1.5 text-xs font-semibold text-[#000000] focus:outline-none"
                          value={orderSearchId}
                          onChange={(e) => setOrderSearchId(e.target.value)}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[9px] font-bold text-[#000000] uppercase tracking-wider mb-1">
                        Customer Name
                      </label>
                      <input
                        type="text"
                        placeholder="Search name..."
                        className="w-full bg-[#FFFFFF]/30 border border-black/10 focus:border-[var(--accent)] rounded-lg px-3 py-1.5 text-xs font-semibold text-[#000000] focus:outline-none"
                        value={orderSearchName}
                        onChange={(e) => setOrderSearchName(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="block text-[9px] font-bold text-[#000000] uppercase tracking-wider mb-1">
                        Customer Phone
                      </label>
                      <input
                        type="text"
                        placeholder="Search phone..."
                        className="w-full bg-[#FFFFFF]/30 border border-black/10 focus:border-[var(--accent)] rounded-lg px-3 py-1.5 text-xs font-semibold text-[#000000] focus:outline-none"
                        value={orderSearchPhone}
                        onChange={(e) => setOrderSearchPhone(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="block text-[9px] font-bold text-[#000000] uppercase tracking-wider mb-1">
                        Order Source
                      </label>
                      <select
                        className="w-full bg-[#FFFFFF]/30 border border-black/10 focus:border-[var(--accent)] rounded-lg px-3 py-1.5 text-xs font-bold text-[#000000] focus:outline-none cursor-pointer"
                        value={orderFilterSource}
                        onChange={(e) => setOrderFilterSource(e.target.value)}
                      >
                        <option value="ALL">All Sources</option>
                        <option value="ONLINE">Online Orders</option>
                        <option value="OFFLINE">Offline (POS)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[9px] font-bold text-[#000000] uppercase tracking-wider mb-1">
                        Bill Type
                      </label>
                      <select
                        className="w-full bg-[#FFFFFF]/30 border border-black/10 focus:border-[var(--accent)] rounded-lg px-3 py-1.5 text-xs font-bold text-[#000000] focus:outline-none cursor-pointer"
                        value={orderFilterGst}
                        onChange={(e) => setOrderFilterGst(e.target.value as "ALL" | "GST" | "NONGST")}
                      >
                        <option value="ALL">All Bills</option>
                        <option value="GST">GST Invoices</option>
                        <option value="NONGST">Non-GST Bills</option>
                      </select>
                    </div>
                  </div>
                </div>

                {(() => {
                  const filteredOrders = historyFilteredOrders;

                  if (filteredOrders.length === 0) {
                    return (
                      <div className="flex-1 flex flex-col items-center justify-center border-2 border-dashed border-black/10 rounded-xl bg-[#FFFFFF] py-12">
                        <p className="text-[#000000] font-semibold">
                          No transactions match your search filters.
                        </p>
                      </div>
                    );
                  }

                  return (
                    <div className="bg-[#FFFFFF] border-2 border-black/10 rounded-xl shadow-sm overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-[#FFFFFF] border-b border-black/10 select-none">
                            <th className="p-4 text-[10px] font-bold text-[#000000] uppercase tracking-widest">
                              Order ID
                            </th>
                            <th className="p-4 text-[10px] font-bold text-[#000000] uppercase tracking-widest">
                              Date &amp; Time
                            </th>
                            <th className="p-4 text-[10px] font-bold text-[#000000] uppercase tracking-widest">
                              Customer Name
                            </th>
                            <th className="p-4 text-[10px] font-bold text-[#000000] uppercase tracking-widest">
                              Mobile Number
                            </th>
                            <th className="p-4 text-[10px] font-bold text-[#000000] uppercase tracking-widest">
                              Source
                            </th>
                            <th className="p-4 text-[10px] font-bold text-[#000000] uppercase tracking-widest">
                              Total Due
                            </th>
                            <th className="p-4 text-[10px] font-bold text-[#000000] uppercase tracking-widest text-right">
                              Status
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredOrders.map((order) => (
                            <tr
                              key={order.id}
                              className="border-b border-transparent hover:bg-[#FFFFFF] transition-colors"
                            >
                              <td className="p-4 text-xs font-semibold text-[#000000]">
                                {order.id}
                              </td>
                              <td className="p-4 text-xs font-bold text-[#000000] whitespace-nowrap">
                                {new Date(order.date).toLocaleDateString(
                                  "en-IN",
                                  {
                                    day: "2-digit",
                                    month: "short",
                                    year: "numeric",
                                  },
                                )}
                                <span className="block text-[10px] font-semibold text-black/60">
                                  {new Date(
                                    order.createdAt || order.date,
                                  ).toLocaleTimeString("en-IN", {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                    timeZone: "Asia/Kolkata",
                                  })}
                                </span>
                              </td>
                              <td className="p-4 text-xs font-bold text-[#000000]">
                                {order.customerName}
                              </td>
                              <td className="p-4 text-xs font-mono font-bold text-[#000000]">
                                {order.customerPhone || "-"}
                              </td>
                              <td className="p-4">
                                <div className="flex flex-col items-start gap-1">
                                  <span
                                    className={`px-2 py-0.5 rounded text-[9px] font-bold tracking-widest border ${order.source === "ONLINE" ? "border-[#00A86B] text-[#00A86B] bg-[#00A86B]/10" : "border-[#27272A] text-[#27272A] bg-[#27272A]/10"}`}
                                  >
                                    {order.source}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded text-[9px] font-bold tracking-widest border ${order.isGst ? "border-[var(--accent)] text-[var(--accent)] bg-[var(--accent)]/10" : "border-black/20 text-[#111827] bg-black/5"}`}
                                  >
                                    {order.isGst ? "GST" : "NON-GST"}
                                  </span>
                                </div>
                              </td>
                              <td className="p-4 text-sm font-black text-[var(--accent)]">
                                ₹{order.grandTotal.toLocaleString()}
                              </td>
                              <td className="p-4 text-right">
                                <div className="flex flex-row items-center justify-end gap-1.5">
                                  <span className="px-3 py-1 rounded bg-[#10B981]/10 text-[#10B981] text-[10px] font-bold uppercase tracking-wider hidden lg:inline-block mr-1">
                                    {order.status}
                                  </span>
                                  <button
                                    onClick={() => resendWhatsApp(order)}
                                    title="Send on WhatsApp"
                                    aria-label="Send on WhatsApp"
                                    className="flex items-center justify-center w-8 h-8 bg-[#10B981]/10 hover:bg-[#10B981]/20 text-[#10B981] rounded-md transition-colors cursor-pointer"
                                  >
                                    <svg
                                      className="w-4 h-4"
                                      viewBox="0 0 24 24"
                                      fill="currentColor"
                                    >
                                      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 0 0-.57-.012c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z" />
                                    </svg>
                                  </button>
                                  <button
                                    onClick={() => setActiveInvoiceId(order.id)}
                                    title="View invoice"
                                    aria-label="View invoice"
                                    className="flex items-center justify-center w-8 h-8 bg-[var(--accent)]/10 hover:bg-[var(--accent)]/20 text-[var(--accent)] rounded-md transition-colors cursor-pointer"
                                  >
                                    <svg
                                      className="w-4 h-4"
                                      fill="none"
                                      viewBox="0 0 24 24"
                                      stroke="currentColor"
                                    >
                                      <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth={2}
                                        d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                                      />
                                    </svg>
                                  </button>
                                  <button
                                    onClick={() => setSelectedOrder(order)}
                                    title="Order details"
                                    aria-label="Order details"
                                    className="flex items-center justify-center w-8 h-8 bg-black/5 hover:bg-black/10 text-[#000000] rounded-md transition-colors cursor-pointer"
                                  >
                                    <svg
                                      className="w-4 h-4"
                                      fill="none"
                                      viewBox="0 0 24 24"
                                      stroke="currentColor"
                                    >
                                      <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth={2}
                                        d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                                      />
                                      <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth={2}
                                        d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
                                      />
                                    </svg>
                                  </button>
                                  {role === "admin" && (
                                    <button
                                      onClick={() =>
                                        handleDeleteOrder(order.id)
                                      }
                                      title="Delete order"
                                      aria-label="Delete order"
                                      className="flex items-center justify-center w-8 h-8 bg-[#DC2626]/10 hover:bg-[#DC2626]/20 text-[#DC2626] rounded-md transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        )}

        {canSee("analytics") && activeTab === "analytics" && (
          <div className="flex-1 flex flex-col max-w-[1400px] min-w-0 mx-auto w-full pb-8 pr-2">
            {/* Header Panel */}
            <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 mb-4">
              <div>
                <h2 className="text-[28px] font-black text-[#000000] tracking-tight">
                  {analyticsGstFilter === "gst"
                    ? "GST Revenue"
                    : analyticsGstFilter === "nongst"
                      ? "Non-GST Revenue"
                      : "Revenue Analytics"}
                </h2>
                <p className="text-xs text-[#000000] font-semibold mt-1">
                  {analyticsGstFilter === "gst"
                    ? "GST invoices only — taxable sales dashboard"
                    : analyticsGstFilter === "nongst"
                      ? "Non-GST bills only — retail sales dashboard"
                      : "All bills — full store & channel insights"}
                </p>
              </div>

              {/* Period Filters & Refresh Button */}
              <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto">
                {analyticsSubTab !== "today" && (
                  <>
                    <div className="flex flex-wrap items-center bg-[#FFFFFF] border border-black/10 rounded-xl p-1 gap-1 max-w-full">
                      <span className="text-[9px] font-bold text-[#000000] uppercase tracking-wider px-2">
                        Period:
                      </span>
                      {(["all", "today", "week", "month", "year"] as const).map(
                        (p) => {
                          const displayLabel =
                            p === "all"
                              ? "All Time"
                              : p === "today"
                                ? "Today"
                                : p === "week"
                                  ? "This Week"
                                  : p === "month"
                                    ? "This Month"
                                    : "This Year";
                          const isActive = analyticsPeriod === p;
                          return (
                            <button
                              key={p}
                              onClick={() => {
                                setAnalyticsPeriod(p);
                                setAnalyticsStartDate("");
                                setAnalyticsEndDate("");
                              }}
                              className={`px-3 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all cursor-pointer ${
                                isActive
                                  ? "bg-[var(--accent)] text-[#FFFFFF] shadow-sm"
                                  : "text-[#000000] hover:bg-[#000000]/50"
                              }`}
                            >
                              {displayLabel}
                            </button>
                          );
                        },
                      )}
                    </div>

                    <div className="flex flex-wrap items-center border rounded-xl px-3 py-1.5 gap-2 shadow-sm bg-white border-black/10 min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="text-[9px] font-bold uppercase tracking-wider text-[#000000]">
                          From:
                        </span>
                        <input
                          type="date"
                          value={analyticsStartDate}
                          onChange={(e) => {
                            setAnalyticsPeriod("custom");
                            setAnalyticsStartDate(e.target.value);
                          }}
                          className="text-xs font-bold bg-transparent border-none outline-none focus:ring-0 cursor-pointer text-[#000000] w-[115px]"
                        />
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="text-[9px] font-bold uppercase tracking-wider text-[#000000]">
                          To:
                        </span>
                        <input
                          type="date"
                          value={analyticsEndDate}
                          onChange={(e) => {
                            setAnalyticsPeriod("custom");
                            setAnalyticsEndDate(e.target.value);
                          }}
                          className="text-xs font-bold bg-transparent border-none outline-none focus:ring-0 cursor-pointer text-[#000000] w-[115px]"
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* GST / Non-GST Dashboard Switch */}
            <div className="flex items-center gap-1 bg-[#FFFFFF] border border-black/10 rounded-xl p-1 mb-6 w-full sm:w-auto sm:self-start">
              {(
                [
                  ["all", "All Bills"],
                  ["gst", "GST Invoices"],
                  ["nongst", "Non-GST Bills"],
                ] as const
              ).map(([key, label]) => {
                const isActive = analyticsGstFilter === key;
                return (
                  <button
                    key={key}
                    onClick={() => setAnalyticsGstFilter(key)}
                    className={`flex-1 sm:flex-none px-4 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all cursor-pointer ${
                      isActive
                        ? key === "gst"
                          ? "bg-[var(--accent)] text-white shadow-sm"
                          : key === "nongst"
                            ? "bg-[#111827] text-white shadow-sm"
                            : "bg-[var(--accent)] text-white shadow-sm"
                        : "text-[#000000] hover:bg-black/5"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {/* Sub Navigation Tabs */}
            <div className="flex border-b border-black/10 mb-6 gap-6 overflow-x-auto scrollbar-none pb-0.5 w-full shrink-0">
              {(["revenue", "today", "products", "coupons"] as const).map(
                (tab) => {
                  const isActive = analyticsSubTab === tab;
                  const displayLabel =
                    tab === "today"
                      ? "Today's Sales"
                      : tab === "revenue"
                        ? "Revenue"
                        : tab === "products"
                          ? "Products"
                          : "Coupons";
                  return (
                    <button
                      key={tab}
                      onClick={() => setAnalyticsSubTab(tab)}
                      className={`pb-3 text-xs font-bold uppercase tracking-wider transition-all relative cursor-pointer shrink-0 ${
                        isActive
                          ? "text-[var(--accent)]"
                          : "text-[#000000] hover:text-[#000000]"
                      }`}
                    >
                      {displayLabel}
                      {isActive && (
                        <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--accent)] rounded-full" />
                      )}
                    </button>
                  );
                },
              )}
            </div>

            {/* Tab Contents */}
            {analyticsSubTab === "today" && (
              <>
                {/* Today's KPI Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-3 gap-4 mb-8">
                  <div className="bg-white border border-black/10 rounded-xl p-4 shadow-sm hover:shadow-md transition-all">
                    <div className="flex justify-between items-start mb-3">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">
                        Today's Revenue
                      </span>
                      <div className="w-6 h-6 rounded-full bg-[#10B981]/10 flex items-center justify-center">
                        <IndianRupee className="w-3 h-3 text-[#10B981] animate-pulse" />
                      </div>
                    </div>
                    <div className="text-xl font-black text-[#000000] mb-1">
                      ₹{todayRevenue.toLocaleString()}
                    </div>
                    <div className="text-[9px] text-[#000000] font-semibold">
                      Completed today
                    </div>
                  </div>

                  <div className="bg-white border border-black/10 rounded-xl p-4 shadow-sm hover:shadow-md transition-all">
                    <div className="flex justify-between items-start mb-3">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">
                        Today's Bills
                      </span>
                      <div className="w-6 h-6 rounded-full bg-tertiary/10 flex items-center justify-center">
                        <Trophy className="w-3 h-3 text-tertiary animate-swing" />
                      </div>
                    </div>
                    <div className="text-xl font-black text-[#000000] mb-1">
                      {todayOrdersCount}
                    </div>
                    <div className="text-[9px] text-[#000000] font-semibold">
                      Completed today
                    </div>
                  </div>

                  <div className="bg-white border border-black/10 rounded-xl p-4 shadow-sm hover:shadow-md transition-all">
                    <div className="flex justify-between items-start mb-3">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">
                        Today's Items Sold
                      </span>
                      <div className="w-6 h-6 rounded-full bg-[var(--accent)]/10 flex items-center justify-center">
                        <Package className="w-3 h-3 text-[var(--accent)] animate-pop" />
                      </div>
                    </div>
                    <div className="text-xl font-black text-[#000000] mb-1">
                      {todayItemsSold} pcs
                    </div>
                    <div className="text-[9px] text-[#000000] font-semibold">
                      Quantity sold today
                    </div>
                  </div>
                </div>

                {/* Today's Detailed Split */}
                <div className="flex flex-col lg:grid lg:grid-cols-12 gap-6 mb-8">
                  {/* Left Side: Today's Order Source & Leaderboard */}
                  <div className="col-span-8 w-full flex flex-col gap-6">
                    {/* Today's Transactions Table */}
                    <div className="bg-white border border-black/10 rounded-xl p-6 shadow-sm flex-1">
                      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4">
                        <h3 className="font-bold text-[#000000] text-sm">
                          Today's Transactions
                        </h3>

                        {/* Contact Search Input */}
                        <div className="flex items-center border border-black/10 bg-[#FFFFFF] rounded-lg px-3 py-1.5 gap-2 shadow-xs w-full sm:w-auto animate-in fade-in duration-200">
                          <Search className="w-3.5 h-3.5 text-[#000000]" />
                          <input
                            type="text"
                            placeholder="Search contact/invoice..."
                            className="text-xs font-semibold bg-transparent border-none outline-none focus:ring-0 text-[#000000] placeholder:text-[#000000]/50 w-full sm:w-[170px]"
                            value={analyticsSearchPhone}
                            onChange={(e) =>
                              setAnalyticsSearchPhone(e.target.value)
                            }
                          />
                        </div>
                      </div>
                      {todayOrders.length === 0 ? (
                        <div className="text-center text-[#000000] text-xs font-semibold py-12">
                          {analyticsSearchPhone
                            ? "No matching transactions found."
                            : "No orders placed today."}
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="bg-[#FFFFFF] border-b border-black/10">
                                <th className="p-3 text-[10px] font-bold text-[#000000] uppercase tracking-wider">
                                  Invoice ID
                                </th>
                                <th className="p-3 text-[10px] font-bold text-[#000000] uppercase tracking-wider">
                                  Customer No
                                </th>
                                <th className="p-3 text-[10px] font-bold text-[#000000] uppercase tracking-wider">
                                  Source
                                </th>
                                <th className="p-3 text-[10px] font-bold text-[#000000] uppercase tracking-wider text-right">
                                  Items
                                </th>
                                <th className="p-3 text-[10px] font-bold text-[#000000] uppercase tracking-wider text-right">
                                  Grand Total
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {todayOrders.map((order) => (
                                <tr
                                  key={order.id}
                                  className="border-b border-transparent hover:bg-[#FFFFFF]/50 transition-colors"
                                >
                                  <td className="p-3 text-xs font-semibold text-[#000000]">
                                    {order.id}
                                  </td>
                                  <td className="p-3 text-xs font-mono font-bold text-[#000000]">
                                    {order.customerPhone || "-"}
                                  </td>
                                  <td className="p-3">
                                    <span
                                      className={`px-2 py-0.5 rounded text-[9px] font-bold tracking-widest border ${order.source === "ONLINE" ? "border-[#00A86B] text-[#00A86B] bg-[#00A86B]/10" : "border-[#27272A] text-[#27272A] bg-[#27272A]/10"}`}
                                    >
                                      {order.source}
                                    </span>
                                  </td>
                                  <td className="p-3 text-xs font-semibold text-[#000000] text-right">
                                    {order.items.reduce(
                                      (sum, i) =>
                                        sum +
                                        (i.name && !i.name.startsWith("GST (")
                                          ? i.qty
                                          : 0),
                                      0,
                                    )}{" "}
                                    pcs
                                  </td>
                                  <td className="p-3 text-xs font-black text-[var(--accent)] text-right">
                                    ₹{order.grandTotal.toLocaleString()}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right Side: Channel Split & Top items */}
                  <div className="col-span-4 w-full flex flex-col gap-6">
                    {/* Today's Channel Split Card */}
                    <div className="bg-white border border-black/10 rounded-xl p-6 shadow-sm">
                      <h3 className="font-bold text-[#000000] mb-4 text-sm">
                        Today's Channel Split
                      </h3>
                      {todayOrdersCount === 0 ? (
                        <div className="text-center text-[#000000] text-xs font-semibold py-6">
                          No sales today.
                        </div>
                      ) : (
                        <div className="space-y-4">
                          <div className="flex items-center gap-3">
                            <span className="text-[10px] font-bold text-[#27272A] uppercase tracking-wider w-14">
                              Offline
                            </span>
                            <div className="flex-1 h-2.5 bg-[#F3F4F6] rounded-full overflow-hidden">
                              <div
                                className="h-full bg-[#27272A] rounded-full transition-all duration-700"
                                style={{
                                  width: `${(todayOfflineOrdersCount / todayOrdersCount) * 100}%`,
                                }}
                              />
                            </div>
                            <span className="text-[11px] font-black text-[#000000] w-12 text-right">
                              ₹{todayOfflineRevenue.toLocaleString()}
                            </span>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="text-[10px] font-bold text-[#00A86B] uppercase tracking-wider w-14">
                              Online
                            </span>
                            <div className="flex-1 h-2.5 bg-[#F3F4F6] rounded-full overflow-hidden">
                              <div
                                className="h-full bg-[#00A86B] rounded-full transition-all duration-700"
                                style={{
                                  width: `${(todayOnlineOrdersCount / todayOrdersCount) * 100}%`,
                                }}
                              />
                            </div>
                            <span className="text-[11px] font-black text-[#000000] w-12 text-right">
                              ₹{todayOnlineRevenue.toLocaleString()}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Today's Top Products Sold Card */}
                    <div className="bg-white border border-black/10 rounded-xl p-6 shadow-sm flex-1">
                      <h3 className="font-bold text-[#000000] text-sm mb-4">
                        Today's Top Items
                      </h3>
                      {todayTopItems.length === 0 ? (
                        <div className="text-center text-[#000000] text-xs font-semibold py-6">
                          No items sold today.
                        </div>
                      ) : (
                        <div className="space-y-4">
                          {todayTopItems.map((item, idx) => (
                            <div
                              key={item.name}
                              className="flex items-center gap-3"
                            >
                              <span className="text-[11px] font-black text-[#000000] w-4">
                                {idx + 1}
                              </span>
                              <div className="flex-1">
                                <div className="flex justify-between items-center mb-1">
                                  <span className="text-xs font-bold text-[#000000]">
                                    {item.name}
                                  </span>
                                  <span className="text-xs font-black text-[var(--accent)]">
                                    ₹{item.revenue.toLocaleString()}
                                  </span>
                                </div>
                                <div className="h-1.5 bg-[#F3F4F6] rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-[var(--accent)] rounded-full transition-all duration-700"
                                    style={{
                                      width: `${(item.revenue / todayTopItems[0].revenue) * 100}%`,
                                    }}
                                  />
                                </div>
                              </div>
                              <span className="text-[10px] text-[#000000] font-semibold w-10 text-right">
                                {item.qty} pcs
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}

            {analyticsSubTab === "revenue" && (
              <>
                {/* Profit Summary — ONLY visible when viewing All Bills */}
                {analyticsGstFilter === "all" && (
                  <div className="space-y-3 mb-6">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      {/* Card 1: Net Earnings (GST + Non-GST - Expenses) */}
                      {(() => {
                        const netProfit =
                          gstRevenue + nonGstRevenue - analyticsExpensesTotal;
                        const positive = netProfit >= 0;
                        const accent = positive ? "#059669" : "#B91C1C";
                        return (
                          <div
                            className="rounded-2xl p-5 shadow-sm text-white hover:shadow-md transition-all"
                            style={{
                              background: `linear-gradient(135deg, ${accent}, #18181B)`,
                            }}
                          >
                            <div className="flex justify-between items-start mb-2">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-white/90">
                                Net Earnings
                              </span>
                              <div className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center">
                                <PiggyBank className="w-4 h-4 text-white" />
                              </div>
                            </div>
                            <div className="text-2xl font-black text-white">
                              {positive ? "" : "− "}₹
                              {Math.abs(netProfit).toLocaleString("en-IN", {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}
                            </div>
                            <div className="text-[9px] text-white/95 font-black mt-1 tracking-wide">
                              GST + Non-GST − Expenses
                            </div>
                          </div>
                        );
                      })()}

                      {/* Card 2: GST Revenue */}
                      <div className="bg-white border border-[var(--accent)]/30 rounded-2xl p-5 shadow-sm hover:shadow-md transition-all">
                        <div className="flex justify-between items-start mb-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">
                            GST Sales
                          </span>
                          <div className="w-8 h-8 rounded-full bg-[var(--accent)]/10 flex items-center justify-center">
                            <IndianRupee className="w-4 h-4 text-[var(--accent)]" />
                          </div>
                        </div>
                        <div className="text-2xl font-black text-[var(--accent)]">
                          ₹
                          {gstRevenue.toLocaleString("en-IN", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </div>
                        <div className="text-[9px] text-[#000000] font-semibold mt-1">
                          {gstOrdersCount} GST invoices
                        </div>
                      </div>

                      {/* Card 3: Non-GST Revenue */}
                      <div className="bg-white border border-[#059669]/30 rounded-2xl p-5 shadow-sm hover:shadow-md transition-all">
                        <div className="flex justify-between items-start mb-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">
                            Non-GST Sales
                          </span>
                          <div className="w-8 h-8 rounded-full bg-[#059669]/10 flex items-center justify-center">
                            <TrendingUp className="w-4 h-4 text-[#059669]" />
                          </div>
                        </div>
                        <div className="text-2xl font-black text-[#059669]">
                          + ₹
                          {nonGstRevenue.toLocaleString("en-IN", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </div>
                        <div className="text-[9px] text-[#000000] font-semibold mt-1">
                          {nonGstOrdersCount} retail bills
                        </div>
                      </div>

                      {/* Card 4: Total Expenses */}
                      <div className="bg-white border border-[#B91C1C]/30 rounded-2xl p-5 shadow-sm hover:shadow-md transition-all">
                        <div className="flex justify-between items-start mb-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">
                            Total Expenses
                          </span>
                          <div className="w-8 h-8 rounded-full bg-[#B91C1C]/10 flex items-center justify-center">
                            <TrendingDown className="w-4 h-4 text-[#B91C1C]" />
                          </div>
                        </div>
                        <div className="text-2xl font-black text-[#B91C1C]">
                          − ₹
                          {analyticsExpensesTotal.toLocaleString("en-IN", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </div>
                        <button
                          onClick={() => setActiveTab("expenses")}
                          className="text-[9px] text-[#B91C1C] font-bold mt-1 underline underline-offset-2 cursor-pointer hover:opacity-80 block"
                        >
                          Money out — Expense Tracker
                        </button>
                      </div>
                    </div>

                    {/* Formula Calculation Banner */}
                    <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 shadow-xs flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-black uppercase tracking-wider text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md">
                          Calculation Formula
                        </span>
                        <span className="text-slate-600 font-semibold">
                          GST (₹
                          {gstRevenue.toLocaleString("en-IN", {
                            minimumFractionDigits: 2,
                          })}
                          ) + Non-GST (₹
                          {nonGstRevenue.toLocaleString("en-IN", {
                            minimumFractionDigits: 2,
                          })}
                          ) − Expenses (₹
                          {analyticsExpensesTotal.toLocaleString("en-IN", {
                            minimumFractionDigits: 2,
                          })}
                          )
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 font-bold">
                        <span className="text-slate-500">= Net Profit:</span>
                        <span
                          className={`font-black font-mono text-sm ${
                            gstRevenue +
                              nonGstRevenue -
                              analyticsExpensesTotal >=
                            0
                              ? "text-emerald-600"
                              : "text-rose-600"
                          }`}
                        >
                          ₹
                          {(
                            gstRevenue +
                            nonGstRevenue -
                            analyticsExpensesTotal
                          ).toLocaleString("en-IN", {
                            minimumFractionDigits: 2,
                          })}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Top 5x2 KPI Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
                  {/* Row 1 */}
                  <div className="bg-white border border-black/10 rounded-xl p-4 shadow-sm hover:shadow-md transition-all">
                    <div className="flex justify-between items-start mb-3">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">
                        Total Revenue
                      </span>
                      <div className="w-6 h-6 rounded-full bg-[#10B981]/10 flex items-center justify-center">
                        <IndianRupee className="w-3 h-3 text-[#10B981] animate-pulse" />
                      </div>
                    </div>
                    <div className="text-xl font-black text-[#000000] mb-1">
                      ₹
                      {totalRevenueAmount.toLocaleString("en-IN", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </div>
                    <div className="text-[9px] text-[#000000] font-semibold">
                      {analyticsGstFilter === "all"
                        ? `GST (₹${gstRevenue.toLocaleString("en-IN")}) + Non-GST (₹${nonGstRevenue.toLocaleString("en-IN")})`
                        : "POS + manual combined"}
                    </div>
                  </div>

                  <div className="bg-white border border-black/10 rounded-xl p-4 shadow-sm hover:shadow-md transition-all">
                    <div className="flex justify-between items-start mb-3">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">
                        Completed Bills
                      </span>
                      <div className="w-6 h-6 rounded-full bg-[#10B981]/10 flex items-center justify-center">
                        <Trophy className="w-3 h-3 text-[#10B981] animate-swing" />
                      </div>
                    </div>
                    <div className="text-xl font-black text-[#000000] mb-1">
                      {totalOrdersCount}
                    </div>
                    <div className="text-[9px] text-[#000000] font-semibold">
                      POS + manual bills
                    </div>
                  </div>

                  <div className="bg-white border border-black/10 rounded-xl p-4 shadow-sm hover:shadow-md transition-all">
                    <div className="flex justify-between items-start mb-3">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">
                        Offline Bills
                      </span>
                      <div className="w-6 h-6 rounded-full bg-[#06B6D4]/10 flex items-center justify-center">
                        <IndianRupee className="w-3 h-3 text-[#06B6D4] animate-bounce" />
                      </div>
                    </div>
                    <div className="text-xl font-black text-[#000000] mb-1">
                      ₹
                      {offlineRevenue.toLocaleString("en-IN", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </div>
                    <div className="text-[9px] text-[#000000] font-semibold">
                      Walk-in POS sales
                    </div>
                  </div>

                  <div className="bg-white border border-black/10 rounded-xl p-4 shadow-sm hover:shadow-md transition-all">
                    <div className="flex justify-between items-start mb-3">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">
                        Online Bills
                      </span>
                      <div className="w-6 h-6 rounded-full bg-[var(--accent-strong)]/10 flex items-center justify-center">
                        <IndianRupee className="w-3 h-3 text-[var(--accent-strong)] animate-float" />
                      </div>
                    </div>
                    <div className="text-xl font-black text-[#000000] mb-1">
                      ₹
                      {onlineRevenue.toLocaleString("en-IN", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </div>
                    <div className="text-[9px] text-[#000000] font-semibold">
                      Online POS sales
                    </div>
                  </div>
                </div>

                <div
                  className={`grid grid-cols-1 sm:grid-cols-2 ${
                    analyticsGstFilter === "all"
                      ? "lg:grid-cols-4"
                      : "lg:grid-cols-3"
                  } gap-4 mb-8`}
                >
                  {/* Row 2 */}
                  <div className="bg-white border border-black/10 rounded-xl p-4 shadow-sm hover:shadow-md transition-all">
                    <div className="flex justify-between items-start mb-3">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">
                        Total Offline Bills
                      </span>
                      <div className="w-6 h-6 rounded-full bg-[#27272A]/10 flex items-center justify-center">
                        <ShoppingBag className="w-3 h-3 text-[#27272A] animate-pulse" />
                      </div>
                    </div>
                    <div className="text-xl font-black text-[#000000] mb-1">
                      {offlineOrders}
                    </div>
                    <div className="text-[9px] text-[#000000] font-semibold">
                      Walk-in POS orders
                    </div>
                  </div>

                  <div className="bg-white border border-black/10 rounded-xl p-4 shadow-sm hover:shadow-md transition-all">
                    <div className="flex justify-between items-start mb-3">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">
                        Total Online Bills
                      </span>
                      <div className="w-6 h-6 rounded-full bg-[var(--accent-strong)]/10 flex items-center justify-center">
                        <Globe className="w-3 h-3 text-[var(--accent-strong)] animate-float" />
                      </div>
                    </div>
                    <div className="text-xl font-black text-[#000000] mb-1">
                      {onlineOrders}
                    </div>
                    <div className="text-[9px] text-[#000000] font-semibold">
                      Online channel orders
                    </div>
                  </div>

                  <div className="bg-white border border-black/10 rounded-xl p-4 shadow-sm hover:shadow-md transition-all">
                    <div className="flex justify-between items-start mb-3">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">
                        Total Items Sold
                      </span>
                      <div className="w-6 h-6 rounded-full bg-[var(--accent)]/10 flex items-center justify-center">
                        <Package className="w-3 h-3 text-[var(--accent)] animate-pop" />
                      </div>
                    </div>
                    <div className="text-xl font-black text-[#000000] mb-1">
                      {totalItemsSold}
                    </div>
                    <div className="text-[9px] text-[#000000] font-semibold">
                      From completed bills
                    </div>
                  </div>

                  {/* Top Product - only shown in All Bills; omitted in GST and Non-GST */}
                  {analyticsGstFilter === "all" && (
                    <div className="bg-white border border-black/10 rounded-xl p-4 shadow-sm hover:shadow-md transition-all">
                      <div className="flex justify-between items-start mb-3">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">
                          Top Product
                        </span>
                        <div className="w-6 h-6 rounded-full bg-[#EC4899]/10 flex items-center justify-center">
                          <Trophy className="w-3 h-3 text-[#EC4899] animate-pop" />
                        </div>
                      </div>
                      <div
                        className="text-xl font-black text-[#000000] mb-1 truncate"
                        title={topProduct}
                      >
                        {topProduct}
                      </div>
                      <div className="text-[9px] text-[#000000] font-semibold">
                        Most sold item
                      </div>
                    </div>
                  )}
                </div>

                {/* Money received by payment method */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-2">
                  <div className="bg-white border border-black/10 rounded-xl p-4 shadow-sm hover:shadow-md transition-all">
                    <div className="flex justify-between items-start mb-3">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">Cash Received</span>
                      <div className="w-6 h-6 rounded-full bg-[#10B981]/10 flex items-center justify-center">
                        <IndianRupee className="w-3 h-3 text-[#10B981]" />
                      </div>
                    </div>
                    <div className="text-xl font-black text-[#000000] mb-1">{rupees(payTotals.cash)}</div>
                    <div className="text-[9px] text-[#000000] font-semibold">{payTotals.cashBills} {payTotals.cashBills === 1 ? "bill" : "bills"}</div>
                  </div>
                  <div className="bg-white border border-black/10 rounded-xl p-4 shadow-sm hover:shadow-md transition-all">
                    <div className="flex justify-between items-start mb-3">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">QR / GPay Received</span>
                      <div className="w-6 h-6 rounded-full bg-[#64748B]/10 flex items-center justify-center">
                        <IndianRupee className="w-3 h-3 text-[#64748B]" />
                      </div>
                    </div>
                    <div className="text-xl font-black text-[#000000] mb-1">{rupees(payTotals.gpay)}</div>
                    <div className="text-[9px] text-[#000000] font-semibold">{payTotals.gpayBills} {payTotals.gpayBills === 1 ? "bill" : "bills"}</div>
                  </div>
                  <div className="bg-white border border-black/10 rounded-xl p-4 shadow-sm hover:shadow-md transition-all">
                    <div className="flex justify-between items-start mb-3">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">Card Received</span>
                      <div className="w-6 h-6 rounded-full bg-[#2563EB]/10 flex items-center justify-center">
                        <IndianRupee className="w-3 h-3 text-[#2563EB]" />
                      </div>
                    </div>
                    <div className="text-xl font-black text-[#000000] mb-1">{rupees(payTotals.card)}</div>
                    <div className="text-[9px] text-[#000000] font-semibold">{payTotals.cardBills} {payTotals.cardBills === 1 ? "bill" : "bills"}</div>
                  </div>
                  <div className="bg-white border border-black/10 rounded-xl p-4 shadow-sm hover:shadow-md transition-all">
                    <div className="flex justify-between items-start mb-3">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">Split Received</span>
                      <div className="w-6 h-6 rounded-full bg-[#EC4899]/10 flex items-center justify-center">
                        <IndianRupee className="w-3 h-3 text-[#EC4899]" />
                      </div>
                    </div>
                    <div className="text-xl font-black text-[#000000] mb-1">{rupees(payTotals.splitTotal)}</div>
                    <div className="text-[9px] text-[#000000] font-semibold">{payTotals.splitBills} {payTotals.splitBills === 1 ? "bill" : "bills"} · {[payTotals.splitCash > 0 && `Cash ${rupees(payTotals.splitCash)}`, payTotals.splitGpay > 0 && `QR / GPay ${rupees(payTotals.splitGpay)}`, payTotals.splitCard > 0 && `Card ${rupees(payTotals.splitCard)}`].filter(Boolean).join(" + ") || "No split bills"}</div>
                  </div>
                </div>
                <p className="text-[11px] font-semibold text-[#000000]/60 mb-6">
                  Split bills are already included in the Cash, QR / GPay and Card boxes (the Split box shows how much of them came from split payments).
                </p>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-8">
                  <div className="bg-white border border-[#2563EB]/30 rounded-xl p-4 shadow-sm">
                    <div className="flex justify-between items-start mb-3">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#2563EB]">Credit Sales</span>
                      <div className="w-6 h-6 rounded-full bg-[#2563EB]/10 flex items-center justify-center">
                        <IndianRupee className="w-3 h-3 text-[#2563EB]" />
                      </div>
                    </div>
                    <div className="text-2xl font-black text-[#DC2626] mb-1">{rupees(creditOwedTotal)}</div>
                    <div className="text-[10px] text-[#000000] font-semibold mb-3">Outstanding · {creditOwed.length} unpaid bills</div>
                    <div className="flex justify-between items-center border-t border-black/10 pt-3 text-xs font-bold">
                      <span>Collected ({creditCollected.length})</span>
                      <span className="text-[#059669]">{rupees(creditCollectedTotal)}</span>
                    </div>
                    <p className="text-[10px] font-semibold text-[#000000]/50 mt-1">Collected credit is in Cash / QR / Card by how it was paid.</p>
                  </div>
                  <div className="bg-white border border-[#F59E0B]/40 rounded-xl p-4 shadow-sm">
                    <div className="flex justify-between items-start mb-3">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#B45309]">Advance Orders</span>
                      <div className="w-6 h-6 rounded-full bg-[#F59E0B]/10 flex items-center justify-center">
                        <IndianRupee className="w-3 h-3 text-[#F59E0B]" />
                      </div>
                    </div>
                    <div className="text-2xl font-black text-[#B45309] mb-1">{rupees(advanceBalanceTotal)}</div>
                    <div className="text-[10px] text-[#000000] font-semibold mb-3">Balance pending · {openAdvances.length} open orders</div>
                    <div className="flex justify-between items-center border-t border-black/10 pt-3 text-xs font-bold">
                      <span>Deposits received ({openAdvances.length})</span>
                      <span className="text-[#059669]">{rupees(advanceDepositTotal)}</span>
                    </div>
                    <p className="text-[10px] font-semibold text-[#000000]/50 mt-1">Deposits are in Cash / QR / Card; not revenue until the order is completed.</p>
                  </div>
                </div>

                {/* Main Charts & Breakdowns */}
                <div className="flex flex-col lg:grid lg:grid-cols-12 gap-6">
                  {/* Left Chart Column */}
                  <div className="col-span-8 w-full flex flex-col gap-6">
                    {/* Monthly Revenue Trend Chart */}
                    <div className="bg-white border border-black/10 rounded-xl p-6 shadow-sm hover:shadow-md transition-all flex flex-col min-h-[300px]">
                      <div className="flex justify-between items-center mb-6">
                        <div>
                          <h3 className="font-bold text-[#000000] text-sm mb-2 flex items-center">
                            Revenue Trend This Year{" "}
                            <span className="text-[var(--accent)] font-black ml-1.5">
                              {now.getFullYear()}
                            </span>
                          </h3>
                          <div className="flex items-center gap-3">
                            <span className="text-xl font-black text-[#000000]">
                              ₹{totalYearRevenue.toLocaleString()}
                            </span>
                            {avgMonthRevenue > 0 && (
                              <span className="bg-[#FFFFFF] border border-black/10 text-[var(--accent)] px-2 py-0.5 rounded text-[10px] font-bold">
                                Avg ₹
                                {Math.round(avgMonthRevenue).toLocaleString()}
                                /mo
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {orders.length === 0 ? (
                        <div className="flex-1 flex items-center justify-center text-[#000000] text-sm font-semibold">
                          Process orders to see yearly revenue trend.
                        </div>
                      ) : (
                        <div className="flex-1 overflow-x-auto scrollbar-thin pb-2">
                          <div className="flex items-end justify-between px-2 gap-1 relative mt-4 min-w-[500px] h-[170px] pt-10">
                            {monthNames.map((month, i) => (
                              <div
                                key={month}
                                className="flex flex-col items-center gap-1.5 w-full group/bar relative outline-none"
                                tabIndex={0}
                              >
                                {/* Monthly sales text on top for mobile/visibility */}
                                <span className="text-[8px] font-black text-[var(--accent)] h-3 flex items-end">
                                  {monthRevenue[i] > 0
                                    ? monthRevenue[i] >= 1000
                                      ? `₹${(monthRevenue[i] / 1000).toFixed(1)}k`
                                      : `₹${monthRevenue[i]}`
                                    : ""}
                                </span>

                                {/* Tooltip */}
                                <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 bg-[#000000] text-white text-[10px] font-bold px-2 py-1.5 rounded-lg opacity-0 group-hover/bar:opacity-100 group-focus/bar:opacity-100 transition-all duration-200 whitespace-nowrap pointer-events-none z-10 shadow-lg">
                                  <div className="text-[9px] text-white/70 font-semibold mb-0.5">
                                    {monthNames[i]}
                                  </div>
                                  ₹{(monthRevenue[i] || 0).toLocaleString()}
                                  <div className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-[#000000]"></div>
                                </div>
                                <div
                                  className="w-full max-w-[24px] bg-[var(--accent)] rounded-t-sm transition-all duration-1000 group-hover/bar:bg-[#6E9DB8] cursor-pointer min-h-[4px]"
                                  style={{
                                    height: `${Math.max(4, (monthRevenue[i] / maxMonthRevenue) * 100)}px`,
                                  }}
                                />
                                <span className="text-[10px] font-bold text-[#000000] uppercase">
                                  {month}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Weekly Revenue Bar Chart */}
                    <div className="bg-white border border-black/10 rounded-xl p-6 shadow-sm hover:shadow-md transition-all flex flex-col min-h-[250px]">
                      <div className="flex justify-between items-center mb-6">
                        <div>
                          <h3 className="font-bold text-[#000000] text-sm flex items-center">
                            Revenue This Week{" "}
                            <span className="text-[var(--accent)] font-black ml-1.5">
                              (Week {currentWeekNumber} of {now.getFullYear()})
                            </span>
                          </h3>
                          <p className="text-[10px] text-[#000000] font-semibold mt-1">
                            ₹
                            {weekRevenue
                              .reduce((a, b) => a + b, 0)
                              .toLocaleString()}{" "}
                            total
                          </p>
                        </div>
                      </div>

                      {orders.length === 0 ? (
                        <div className="flex-1 flex items-center justify-center text-[#000000] text-sm font-semibold">
                          Process orders to see weekly revenue.
                        </div>
                      ) : (
                        <div className="flex-1 flex items-end justify-between px-2 gap-2">
                          {dayNames.map((day, i) => (
                            <div
                              key={day}
                              className="flex flex-col items-center gap-3 w-full group/bar relative outline-none"
                              tabIndex={0}
                            >
                              <span className="text-[9px] font-black text-[var(--accent)]">
                                {weekRevenue[i] > 0
                                  ? `₹${weekRevenue[i] >= 1000 ? (weekRevenue[i] / 1000).toFixed(1) + "k" : weekRevenue[i]}`
                                  : ""}
                              </span>

                              {/* Tooltip for exact weekly revenue */}
                              <div className="absolute bottom-[52px] mb-2 left-1/2 -translate-x-1/2 bg-[#000000] text-white text-[10px] font-bold px-2 py-1.5 rounded-lg opacity-0 group-hover/bar:opacity-100 group-focus/bar:opacity-100 transition-all duration-200 whitespace-nowrap pointer-events-none z-10 shadow-lg">
                                <div className="text-[9px] text-white/70 font-semibold mb-0.5">
                                  {dayNames[i]}
                                </div>
                                ₹{(weekRevenue[i] || 0).toLocaleString()}
                                <div className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-[#000000]"></div>
                              </div>

                              <div className="w-full max-w-[20px] h-32 bg-[#F3F4F6] rounded-full relative overflow-hidden cursor-pointer">
                                <div
                                  className="absolute bottom-0 w-full bg-[var(--accent)] rounded-full transition-all duration-1000 group-hover/bar:bg-[#6E9DB8]"
                                  style={{
                                    height: `${(weekRevenue[i] / maxWeekRevenue) * 100}%`,
                                  }}
                                />
                              </div>
                              <span className="text-[10px] font-bold text-[#000000] uppercase">
                                {day}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right Column (Breakdowns) */}
                  <div className="col-span-4 w-full flex flex-col gap-6">
                    {/* Order Source Breakdown */}
                    <div className="bg-white border border-black/10 rounded-xl p-6 shadow-sm hover:shadow-md transition-all">
                      <h3 className="font-bold text-[#000000] mb-4 text-sm">
                        Order Source
                      </h3>
                      {totalOrdersCount === 0 ? (
                        <div className="text-center text-[#000000] text-sm font-semibold py-6">
                          No orders yet.
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-3 mb-4">
                            <span className="text-[10px] font-bold text-[#27272A] uppercase tracking-wider w-14">
                              Offline
                            </span>
                            <div className="flex-1 h-2.5 bg-[#F3F4F6] rounded-full overflow-hidden">
                              <div
                                className="h-full bg-[#27272A] rounded-full transition-all duration-700"
                                style={{
                                  width: `${(offlineOrders / totalOrdersCount) * 100}%`,
                                }}
                              />
                            </div>
                            <span className="text-[11px] font-black text-[#000000] w-8 text-right">
                              {offlineOrders}
                            </span>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="text-[10px] font-bold text-[#00A86B] uppercase tracking-wider w-14">
                              Online
                            </span>
                            <div className="flex-1 h-2.5 bg-[#F3F4F6] rounded-full overflow-hidden">
                              <div
                                className="h-full bg-[#00A86B] rounded-full transition-all duration-700"
                                style={{
                                  width: `${(onlineOrders / totalOrdersCount) * 100}%`,
                                }}
                              />
                            </div>
                            <span className="text-[11px] font-black text-[#000000] w-8 text-right">
                              {onlineOrders}
                            </span>
                          </div>
                        </>
                      )}
                    </div>

                    {/* Top Items by Revenue */}
                    <div className="bg-white border border-black/10 rounded-xl p-6 shadow-sm hover:shadow-md transition-all flex-1">
                      <h3 className="font-bold text-[#000000] text-sm mb-4">
                        Top Items by Revenue
                      </h3>
                      {topItems.length === 0 ? (
                        <div className="text-center text-[#000000] text-sm font-semibold py-6">
                          No items sold yet.
                        </div>
                      ) : (
                        <div className="space-y-4">
                          {topItems.map((item, idx) => (
                            <div
                              key={item.name}
                              className="flex items-center gap-3"
                            >
                              <span className="text-[11px] font-black text-[#000000] w-4">
                                {idx + 1}
                              </span>
                              <div className="flex-1">
                                <div className="flex justify-between items-center mb-1.5">
                                  <span className="text-xs font-bold text-[#000000]">
                                    {item.name}
                                  </span>
                                  <span className="text-xs font-black text-[var(--accent)]">
                                    ₹{item.revenue.toLocaleString()}
                                  </span>
                                </div>
                                <div className="h-1.5 bg-[#F3F4F6] rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-[var(--accent)] rounded-full transition-all duration-700"
                                    style={{
                                      width: `${(item.revenue / topItems[0].revenue) * 100}%`,
                                    }}
                                  />
                                </div>
                              </div>
                              <span className="text-[10px] text-[#000000] font-semibold w-10 text-right">
                                {item.qty} pcs
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}

            {analyticsSubTab === "products" && (
              <div className="bg-white border border-black/10 rounded-xl p-6 shadow-sm">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4">
                  <h3 className="font-bold text-[#000000] text-sm">
                    Product Sales Leaderboard
                  </h3>

                  {/* Product Search Input */}
                  <div className="flex items-center border border-black/10 bg-[#FFFFFF] rounded-lg px-3 py-1.5 gap-2 shadow-xs w-full sm:w-auto animate-in fade-in duration-200">
                    <Search className="w-3.5 h-3.5 text-[#000000]" />
                    <input
                      type="text"
                      placeholder="Search product..."
                      className="text-xs font-semibold bg-transparent border-none outline-none focus:ring-0 text-[#000000] placeholder:text-[#000000]/50 w-full sm:w-[180px]"
                      value={productSearchQuery}
                      onChange={(e) => setProductSearchQuery(e.target.value)}
                    />
                  </div>
                </div>

                {Object.keys(itemSales).length === 0 ? (
                  <div className="text-center text-[#000000] text-sm font-semibold py-12">
                    No products sold in this period.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[#FFFFFF] border-b border-black/10">
                          <th className="p-3 text-[10px] font-bold text-[#000000] uppercase tracking-wider">
                            Rank
                          </th>
                          <th className="p-3 text-[10px] font-bold text-[#000000] uppercase tracking-wider">
                            Product Name
                          </th>
                          <th className="p-3 text-[10px] font-bold text-[#000000] uppercase tracking-wider text-right">
                            Qty Sold
                          </th>
                          <th className="p-3 text-[10px] font-bold text-[#000000] uppercase tracking-wider text-right">
                            Revenue
                          </th>
                          <th className="p-3 text-[10px] font-bold text-[#000000] uppercase tracking-wider">
                            Market Share
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.values(itemSales).filter((item) =>
                          item.name
                            .toLowerCase()
                            .includes(productSearchQuery.toLowerCase()),
                        ).length === 0 ? (
                          <tr>
                            <td
                              colSpan={5}
                              className="text-center py-12 text-sm font-semibold text-[#000000]"
                            >
                              No matching products found.
                            </td>
                          </tr>
                        ) : (
                          Object.values(itemSales)
                            .filter((item) =>
                              item.name
                                .toLowerCase()
                                .includes(productSearchQuery.toLowerCase()),
                            )
                            .sort((a, b) => b.revenue - a.revenue)
                            .map((item, idx) => {
                              const share =
                                totalRevenueAmount > 0
                                  ? (item.revenue / totalRevenueAmount) * 100
                                  : 0;
                              return (
                                <tr
                                  key={item.name}
                                  className="border-b border-transparent hover:bg-[#FFFFFF]/50 transition-colors"
                                >
                                  <td className="p-3 text-xs font-black text-[#000000]">
                                    {idx + 1}
                                  </td>
                                  <td className="p-3 text-xs font-bold text-[#000000]">
                                    {item.name}
                                  </td>
                                  <td className="p-3 text-xs font-bold text-[#000000] text-right">
                                    {item.qty} pcs
                                  </td>
                                  <td className="p-3 text-xs font-black text-[var(--accent)] text-right">
                                    ₹{item.revenue.toLocaleString()}
                                  </td>
                                  <td className="p-3 w-1/4">
                                    <div className="flex items-center gap-3">
                                      <div className="flex-1 h-2 bg-[#F3F4F6] rounded-full overflow-hidden">
                                        <div
                                          className="h-full bg-[var(--accent)] rounded-full"
                                          style={{ width: `${share}%` }}
                                        />
                                      </div>
                                      <span className="text-[10px] font-bold text-[#000000] w-8">
                                        {share.toFixed(1)}%
                                      </span>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {analyticsSubTab === "coupons" && (
              <div className="flex flex-col lg:grid lg:grid-cols-3 gap-6">
                <div className="col-span-1 w-full bg-white border border-black/10 rounded-xl p-6 shadow-sm flex flex-col gap-6">
                  <h3 className="font-bold text-[#000000] text-sm">
                    Discount Summary
                  </h3>

                  <div className="p-4 bg-[#FFFFFF] border border-black/10 rounded-lg">
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">
                        Total Discounts Given
                      </span>
                      <Percent className="w-4 h-4 text-[var(--accent)]" />
                    </div>
                    <span className="text-2xl font-black text-[var(--accent)]">
                      ₹
                      {analyticsFilteredOrders
                        .reduce((acc, o) => acc + o.discount, 0)
                        .toLocaleString()}
                    </span>
                  </div>

                  <div className="p-4 bg-[#FFFFFF] border border-black/10 rounded-lg">
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">
                        Discounted Orders
                      </span>
                      <Calendar className="w-4 h-4 text-tertiary" />
                    </div>
                    <span className="text-2xl font-black text-[#000000]">
                      {
                        analyticsFilteredOrders.filter((o) => o.discount > 0)
                          .length
                      }
                    </span>
                  </div>

                  <div className="p-4 bg-[#FFFFFF] border border-black/10 rounded-lg">
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">
                        Avg Discount Per Order
                      </span>
                      <IndianRupee className="w-4 h-4 text-[#10B981]" />
                    </div>
                    <span className="text-2xl font-black text-[#000000]">
                      ₹
                      {Math.round(
                        analyticsFilteredOrders.filter((o) => o.discount > 0)
                          .length > 0
                          ? analyticsFilteredOrders.reduce(
                              (acc, o) => acc + o.discount,
                              0,
                            ) /
                              analyticsFilteredOrders.filter(
                                (o) => o.discount > 0,
                              ).length
                          : 0,
                      ).toLocaleString()}
                    </span>
                  </div>
                </div>

                <div className="col-span-2 w-full bg-white border border-black/10 rounded-xl p-6 shadow-sm">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4">
                    <h3 className="font-bold text-[#000000] text-sm">
                      Promo Campaign Performance
                    </h3>

                    {/* Coupons Search Input */}
                    <div className="flex items-center border border-black/10 bg-[#FFFFFF] rounded-lg px-3 py-1.5 gap-2 shadow-xs w-full sm:w-auto animate-in fade-in duration-200">
                      <Search className="w-3.5 h-3.5 text-[#000000]" />
                      <input
                        type="text"
                        placeholder="Search code/mobile/amount..."
                        className="text-xs font-semibold bg-transparent border-none outline-none focus:ring-0 text-[#000000] placeholder:text-[#000000]/50 w-full sm:w-[220px]"
                        value={couponSearchQuery}
                        onChange={(e) => setCouponSearchQuery(e.target.value)}
                      />
                    </div>
                  </div>

                  {analyticsFilteredOrders.filter((o) => o.discount > 0)
                    .length === 0 ? (
                    <div className="text-center text-[#000000] text-sm font-semibold py-12">
                      No promotional discounts given in this period.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-[#FFFFFF] border-b border-black/10">
                            <th className="p-3 text-[10px] font-bold text-[#000000] uppercase tracking-wider">
                              Transaction ID
                            </th>
                            <th className="p-3 text-[10px] font-bold text-[#000000] uppercase tracking-wider">
                              Customer Mobile
                            </th>
                            <th className="p-3 text-[10px] font-bold text-[#000000] uppercase tracking-wider text-right">
                              Order Total
                            </th>
                            <th className="p-3 text-[10px] font-bold text-[#000000] uppercase tracking-wider text-right">
                              Discount Applied
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {analyticsFilteredOrders
                            .filter((o) => o.discount > 0)
                            .filter((o) => {
                              const q = couponSearchQuery.toLowerCase();
                              const couponCode =
                                getCouponCodeForOrder(o).toLowerCase();
                              return (
                                o.id.toLowerCase().includes(q) ||
                                couponCode.includes(q) ||
                                (o.customerPhone || "").includes(q) ||
                                o.discount.toString().includes(q) ||
                                o.grandTotal.toString().includes(q)
                              );
                            }).length === 0 ? (
                            <tr>
                              <td
                                colSpan={4}
                                className="text-center py-12 text-sm font-semibold text-[#000000]"
                              >
                                No matching coupon performance records found.
                              </td>
                            </tr>
                          ) : (
                            analyticsFilteredOrders
                              .filter((o) => o.discount > 0)
                              .filter((o) => {
                                const q = couponSearchQuery.toLowerCase();
                                const couponCode =
                                  getCouponCodeForOrder(o).toLowerCase();
                                return (
                                  o.id.toLowerCase().includes(q) ||
                                  couponCode.includes(q) ||
                                  (o.customerPhone || "").includes(q) ||
                                  o.discount.toString().includes(q) ||
                                  o.grandTotal.toString().includes(q)
                                );
                              })
                              .map((order) => (
                                <tr
                                  key={order.id}
                                  className="border-b border-transparent hover:bg-[#FFFFFF]/50 transition-colors"
                                >
                                  <td className="p-3 text-xs font-semibold text-[#000000]">
                                    {order.id}
                                  </td>
                                  <td className="p-3 text-xs font-mono font-bold text-[#000000]">
                                    {order.customerPhone || "-"}
                                  </td>
                                  <td className="p-3 text-xs font-bold text-right text-[#000000]">
                                    ₹{order.grandTotal.toLocaleString()}
                                  </td>
                                  <td className="p-3 text-xs font-black text-[#27272A] text-right">
                                    -₹{order.discount.toLocaleString()}
                                  </td>
                                </tr>
                              ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {canSee("expenses") && activeTab === "expenses" && (
          <div className="flex-1 flex flex-col max-w-[1400px] mx-auto w-full pb-8 pr-2 animate-in fade-in duration-300">
            {/* Header */}
            <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 mb-6">
              <div>
                <h2 className="text-[28px] font-black text-[#000000] tracking-tight flex items-center gap-3">
                  <Wallet className="w-7 h-7 text-[var(--accent)]" />
                  Expense Tracker
                </h2>
                <p className="text-xs text-[#000000] font-semibold mt-1">
                  Record what the shop spends. Expenses are offset against sales
                  to show your real Net Profit on the dashboard.
                </p>
              </div>
              {/* Period filter */}
              <div className="flex flex-wrap items-center gap-1.5 bg-[#FAFAFA] border border-black/10 rounded-xl p-1">
                {(
                  [
                    ["today", "Today"],
                    ["week", "Week"],
                    ["month", "Month"],
                    ["year", "Year"],
                    ["all", "All"],
                    ["custom", "Custom"],
                  ] as [PeriodKey, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    onClick={() => setExpensePeriod(key)}
                    className={`px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                      expensePeriod === key
                        ? "bg-[var(--accent)] text-white shadow-sm"
                        : "text-[#000000] hover:bg-black/5"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {expensePeriod === "custom" && (
              <div className="flex flex-wrap items-end gap-3 mb-6 bg-white border border-black/10 rounded-xl p-4">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#000000] mb-1">
                    From
                  </label>
                  <input
                    type="date"
                    value={expenseStartDate}
                    onChange={(e) => setExpenseStartDate(e.target.value)}
                    className="bg-[#FAFAFA] border border-black/10 rounded-lg px-3 py-2 text-sm text-[#000000] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#000000] mb-1">
                    To
                  </label>
                  <input
                    type="date"
                    value={expenseEndDate}
                    onChange={(e) => setExpenseEndDate(e.target.value)}
                    className="bg-[#FAFAFA] border border-black/10 rounded-lg px-3 py-2 text-sm text-[#000000] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>
            )}

            {/* Summary cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
              <div className="rounded-2xl p-5 shadow-sm text-white bg-gradient-to-br from-[var(--accent)] to-[color-mix(in_srgb,var(--accent)_55%,#000000)]">
                <div className="flex justify-between items-start mb-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-white/90">
                    Total Expenses
                  </span>
                  <div className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center">
                    <Coins className="w-4 h-4 text-white" />
                  </div>
                </div>
                <div className="text-2xl font-black">
                  ₹
                  {expenseStats.total.toLocaleString("en-IN", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </div>
                <div className="text-[9px] text-white/80 font-semibold mt-1 uppercase tracking-wider">
                  {expensePeriod} period
                </div>
              </div>
              <div className="bg-white border border-black/10 rounded-2xl p-5 shadow-sm">
                <div className="flex justify-between items-start mb-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">
                    Entries
                  </span>
                  <div className="w-8 h-8 rounded-full bg-tertiary/10 flex items-center justify-center">
                    <Receipt className="w-4 h-4 text-tertiary" />
                  </div>
                </div>
                <div className="text-2xl font-black text-[#000000]">
                  {expenseStats.count}
                </div>
                <div className="text-[9px] text-[#000000] font-semibold mt-1">
                  Expenses recorded
                </div>
              </div>
              <div className="bg-white border border-black/10 rounded-2xl p-5 shadow-sm">
                <div className="flex justify-between items-start mb-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#000000]">
                    Top Category
                  </span>
                  <div className="w-8 h-8 rounded-full bg-tertiary/10 flex items-center justify-center">
                    <Tag className="w-4 h-4 text-tertiary" />
                  </div>
                </div>
                <div className="text-lg font-black text-[#000000] truncate">
                  {expenseStats.topCategory}
                </div>
                <div className="text-[9px] text-[#000000] font-semibold mt-1">
                  Highest spend
                </div>
              </div>
            </div>

            {/* Two-column: add form + category breakdown */}
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 mb-6">
              {/* Add expense form */}
              <div
                id="expense-form"
                className={`lg:col-span-2 bg-white border rounded-2xl p-5 shadow-sm h-fit scroll-mt-4 ${
                  editingExpenseId ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/15" : "border-black/10"
                }`}
              >
                <h3 className="text-sm font-black text-[#000000] uppercase tracking-wider flex items-center gap-2 mb-4">
                  <span className="w-1.5 h-6 bg-[var(--accent)] rounded-full" />
                  {editingExpenseId ? "Edit Expense" : "Add Expense"}
                </h3>
                <div className="space-y-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-[#000000] mb-1">
                      What for?
                    </label>
                    <input
                      type="text"
                      value={expTitle}
                      onChange={(e) => setExpTitle(e.target.value)}
                      placeholder="e.g. October shop rent"
                      className="w-full bg-[#FAFAFA] border border-black/10 rounded-lg px-3 py-2 text-sm text-[#000000] focus:outline-none focus:border-[var(--accent)] placeholder:text-black/30"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-[#000000] mb-1">
                        Amount (₹)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={expAmount}
                        onChange={(e) =>
                          setExpAmount(
                            e.target.value === ""
                              ? ""
                              : parseFloat(e.target.value),
                          )
                        }
                        placeholder="0.00"
                        className="w-full bg-[#FAFAFA] border border-black/10 rounded-lg px-3 py-2 text-sm text-[#000000] focus:outline-none focus:border-[var(--accent)] placeholder:text-black/30"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-[#000000] mb-1">
                        Date
                      </label>
                      <input
                        type="date"
                        value={expDate}
                        onChange={(e) => setExpDate(e.target.value)}
                        className="w-full bg-[#FAFAFA] border border-black/10 rounded-lg px-3 py-2 text-sm text-[#000000] focus:outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-[#000000] mb-1">
                      Category
                    </label>
                    <select
                      value={expCategoryValue}
                      onChange={(e) => setExpCategory(e.target.value)}
                      className="w-full bg-[#FAFAFA] border border-black/10 rounded-lg px-3 py-2 text-sm text-[#000000] focus:outline-none focus:border-[var(--accent)] cursor-pointer"
                    >
                      {/* An expense being edited may use a category that is now off or deleted. */}
                      {!activeExpenseCategories.includes(expCategoryValue) && (
                        <option value={expCategoryValue}>{expCategoryValue}</option>
                      )}
                      {activeExpenseCategories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setShowExpenseCatManager(true)}
                      className="text-[10px] font-bold text-[var(--accent)] hover:underline mt-1 cursor-pointer"
                    >
                      Add or manage categories
                    </button>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-[#000000] mb-1">
                      Paid via
                    </label>
                    <select
                      value={expPaymentMode}
                      onChange={(e) => setExpPaymentMode(e.target.value)}
                      className="w-full bg-[#FAFAFA] border border-black/10 rounded-lg px-3 py-2 text-sm text-[#000000] focus:outline-none focus:border-[var(--accent)] cursor-pointer"
                    >
                      {EXPENSE_PAYMENT_MODES.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-[#000000] mb-1">
                      Notes (optional)
                    </label>
                    <input
                      type="text"
                      value={expNotes}
                      onChange={(e) => setExpNotes(e.target.value)}
                      placeholder="Reference / supplier / bill no."
                      className="w-full bg-[#FAFAFA] border border-black/10 rounded-lg px-3 py-2 text-sm text-[#000000] focus:outline-none focus:border-[var(--accent)] placeholder:text-black/30"
                    />
                  </div>
                  <button
                    onClick={handleAddExpense}
                    disabled={isSavingExpense}
                    className="w-full mt-1 bg-[var(--accent)] hover:bg-[#27272A] disabled:opacity-60 text-white py-3 rounded-lg font-black text-[11px] uppercase tracking-[0.1em] flex items-center justify-center gap-2 transition-transform active:scale-[0.98] shadow-sm cursor-pointer"
                  >
                    {editingExpenseId ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                    {isSavingExpense
                      ? "Saving…"
                      : editingExpenseId
                        ? "Update Expense"
                        : "Add Expense"}
                  </button>
                  {editingExpenseId && (
                    <button
                      type="button"
                      onClick={cancelEditExpense}
                      disabled={isSavingExpense}
                      className="w-full bg-black/5 hover:bg-black/10 text-[#000000] py-2.5 rounded-lg font-black text-[11px] uppercase tracking-[0.1em] cursor-pointer transition-colors"
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>
              </div>

              {/* Category breakdown */}
              <div className="lg:col-span-3 bg-white border border-black/10 rounded-2xl p-5 shadow-sm">
                <div className="flex items-center justify-between gap-3 mb-4">
                  <h3 className="text-sm font-black text-[#000000] uppercase tracking-wider flex items-center gap-2">
                    <span className="w-1.5 h-6 bg-[var(--accent)] rounded-full" />
                    Spend by Category
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExpenseCatManager((v) => !v);
                      setExpenseCatError(null);
                    }}
                    className="text-[10px] font-bold text-[#000000] bg-white border border-black/10 hover:border-[var(--accent)] px-3 py-2 rounded-lg uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    {showExpenseCatManager ? "Close" : "Manage"}
                  </button>
                </div>
                {showExpenseCatManager ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                    {/* Add category */}
                    <div className="border border-black/10 rounded-2xl p-4">
                      <p className="text-xs font-black text-[#000000] flex items-center gap-2 pb-3 mb-3 border-b border-black/5">
                        <Tag className="w-4 h-4" /> Add Category
                      </p>
                      <label
                        htmlFor="new-expense-category"
                        className="block text-[11px] font-bold text-[#000000]/70 mb-1.5"
                      >
                        Category Name <span className="text-[var(--accent)]">*</span>
                      </label>
                      <input
                        id="new-expense-category"
                        type="text"
                        value={newExpenseCatName}
                        onChange={(e) => {
                          setNewExpenseCatName(e.target.value);
                          setExpenseCatError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleAddExpenseCategory();
                        }}
                        placeholder="e.g. Utility Bills, Packaging"
                        className="w-full bg-[#FAFAFA] border border-black/10 rounded-lg px-3 py-2.5 text-sm text-[#000000] focus:outline-none focus:border-[var(--accent)] placeholder:text-black/30"
                      />
                      {expenseCatError && (
                        <p role="alert" className="text-[11px] font-bold text-[#B91C1C] mt-1.5">
                          {expenseCatError}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={handleAddExpenseCategory}
                        disabled={isSavingExpenseCat || !newExpenseCatName.trim()}
                        className="w-full mt-3 bg-[var(--accent)] hover:bg-[var(--accent-strong)] disabled:opacity-45 disabled:cursor-not-allowed text-[var(--accent-on)] py-2.5 rounded-lg font-black text-[11px] uppercase tracking-[0.1em] flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        {isSavingExpenseCat ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Plus className="w-4 h-4" />
                        )}
                        Add Category
                      </button>
                    </div>

                    {/* Category list */}
                    <div className="border border-black/10 rounded-2xl overflow-hidden">
                      <p className="text-xs font-black text-[#000000] px-4 py-3 bg-[#FAFAFA] border-b border-black/10">
                        Expense Categories ({expenseCategories.length})
                      </p>
                      {expenseCategories.length === 0 ? (
                        <p className="px-4 py-6 text-xs font-semibold text-[#000000]/50 text-center">
                          No categories yet. Add one on the left.
                        </p>
                      ) : (
                        <div className="max-h-80 overflow-y-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="text-[10px] font-black uppercase tracking-wider text-[#000000]/55 border-b border-black/10">
                              <tr>
                                <th className="px-4 py-2">Category Name</th>
                                <th className="px-2 py-2">Status</th>
                                <th className="px-2 py-2 w-8">
                                  <span className="sr-only">Delete</span>
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-black/5">
                              {expenseCategories.map((cat) => (
                                <tr key={cat.id}>
                                  <td className="px-4 py-2.5 font-bold text-[#000000]">{cat.name}</td>
                                  <td className="px-2 py-2.5">
                                    <button
                                      type="button"
                                      onClick={() => toggleExpenseCategory(cat)}
                                      title={
                                        cat.is_active
                                          ? "Click to hide from the expense form"
                                          : "Click to show in the expense form"
                                      }
                                      className={`text-[10px] font-black px-2.5 py-1 rounded-full border cursor-pointer transition-colors ${
                                        cat.is_active
                                          ? "text-[#15803D] bg-[#15803D]/10 border-[#15803D]/25 hover:bg-[#15803D]/20"
                                          : "text-[#000000]/50 bg-black/5 border-black/10 hover:bg-black/10"
                                      }`}
                                    >
                                      {cat.is_active ? "Active" : "Inactive"}
                                    </button>
                                  </td>
                                  <td className="px-2 py-2.5">
                                    <button
                                      type="button"
                                      onClick={() => deleteExpenseCategory(cat)}
                                      aria-label={`Delete ${cat.name}`}
                                      title="Delete category"
                                      className="w-7 h-7 flex items-center justify-center rounded-md text-[#000000]/35 hover:text-[#DC2626] hover:bg-[#DC2626]/10 transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                ) : expenseStats.categoryBreakdown.length === 0 ? (
                  <div className="py-12 text-center">
                    <div className="w-14 h-14 rounded-full bg-tertiary/10 flex items-center justify-center mx-auto mb-4">
                      <PiggyBank className="w-7 h-7 text-tertiary" />
                    </div>
                    <p className="text-sm font-bold text-[#000000]">
                      No expenses in this period yet.
                    </p>
                    <p className="text-xs font-semibold text-[#000000]/60 mt-1">
                      Add your first expense to see the breakdown.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {expenseStats.categoryBreakdown.map((row) => {
                      const max = expenseStats.categoryBreakdown[0].amount || 1;
                      const pct = expenseStats.total
                        ? (row.amount / expenseStats.total) * 100
                        : 0;
                      return (
                        <div key={row.category}>
                          <div className="flex justify-between items-center mb-1">
                            <span className="text-xs font-bold text-[#000000] flex items-center gap-1.5">
                              <Tag className="w-3 h-3 text-tertiary" />
                              {row.category}
                            </span>
                            <span className="text-xs font-black text-[#000000]">
                              ₹
                              {row.amount.toLocaleString("en-IN", {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}
                              <span className="text-[10px] font-bold text-[#000000]/50 ml-1.5">
                                {pct.toFixed(0)}%
                              </span>
                            </span>
                          </div>
                          <div className="h-2.5 bg-black/5 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[var(--accent-strong)] rounded-full transition-all duration-700"
                              style={{ width: `${(row.amount / max) * 100}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Expenses list */}
            <div className="bg-white border border-black/10 rounded-2xl shadow-sm overflow-hidden">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 p-4 border-b border-black/10">
                <h3 className="text-sm font-black text-[#000000] uppercase tracking-wider flex items-center gap-2">
                  <List className="w-4 h-4 text-[var(--accent)]" />
                  Expense Log
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={expenseCategoryFilter}
                    onChange={(e) => setExpenseCategoryFilter(e.target.value)}
                    className="bg-[#FAFAFA] border border-black/10 rounded-lg px-3 py-2 text-xs font-bold text-[#000000] focus:outline-none focus:border-[var(--accent)] cursor-pointer"
                  >
                    <option value="ALL">All categories</option>
                    {expenseStats.allCategories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-black/30 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={expenseSearch}
                      onChange={(e) => setExpenseSearch(e.target.value)}
                      placeholder="Search expenses…"
                      className="bg-[#FAFAFA] border border-black/10 rounded-lg pl-8 pr-3 py-2 text-xs text-[#000000] focus:outline-none focus:border-[var(--accent)] placeholder:text-black/30 w-44"
                    />
                  </div>
                </div>
              </div>

              {expenseStats.filtered.length === 0 ? (
                <div className="py-12 text-center">
                  <div className="w-14 h-14 rounded-full bg-tertiary/10 flex items-center justify-center mx-auto mb-4">
                    <Wallet className="w-7 h-7 text-tertiary" />
                  </div>
                  <p className="text-sm font-bold text-[#000000]">
                    No expenses found.
                  </p>
                  <p className="text-xs font-semibold text-[#000000]/60 mt-1">
                    Try a different period or add a new expense.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[720px]">
                    <thead className="bg-[#FAFAFA] border-b border-black/10 select-none">
                      <tr>
                        <th className="p-3 text-[10px] font-black text-[#000000] uppercase tracking-wider">
                          Date
                        </th>
                        <th className="p-3 text-[10px] font-black text-[#000000] uppercase tracking-wider">
                          Expense
                        </th>
                        <th className="p-3 text-[10px] font-black text-[#000000] uppercase tracking-wider">
                          Category
                        </th>
                        <th className="p-3 text-[10px] font-black text-[#000000] uppercase tracking-wider">
                          Paid via
                        </th>
                        <th className="p-3 text-[10px] font-black text-[#000000] uppercase tracking-wider text-right">
                          Amount
                        </th>
                        <th className="p-3 text-[10px] font-black text-[#000000] uppercase tracking-wider text-center">
                          Action
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {expenseStats.filtered.map((e) => (
                        <tr
                          key={e.id}
                          className="border-b border-black/5 hover:bg-[#FAFAFA] transition-colors"
                        >
                          <td className="p-3 text-xs font-semibold text-[#000000] whitespace-nowrap">
                            {new Date(e.expense_date).toLocaleDateString("en-IN", {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                            })}
                          </td>
                          <td className="p-3">
                            <p className="text-sm font-bold text-[#000000]">
                              {e.title}
                            </p>
                            {e.notes && (
                              <p className="text-[10px] text-[#000000]/50 font-semibold mt-0.5">
                                {e.notes}
                              </p>
                            )}
                          </td>
                          <td className="p-3">
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#000000] bg-black/5 border border-black/10 px-2 py-1 rounded-full uppercase tracking-wider">
                              <Tag className="w-2.5 h-2.5" />
                              {e.category}
                            </span>
                          </td>
                          <td className="p-3">
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#000000]/70">
                              <Banknote className="w-3 h-3" />
                              {e.payment_mode}
                            </span>
                          </td>
                          <td className="p-3 text-right text-sm font-black text-[#B91C1C] whitespace-nowrap">
                            − ₹
                            {e.amount.toLocaleString("en-IN", {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </td>
                          <td className="p-3">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                onClick={() => startEditExpense(e)}
                                title="Edit expense"
                                className={`inline-flex items-center justify-center w-8 h-8 rounded-md transition-colors cursor-pointer ${
                                  editingExpenseId === e.id
                                    ? "bg-[var(--accent)] text-white"
                                    : "bg-black/5 hover:bg-black/10 text-[#000000]"
                                }`}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleDeleteExpense(e.id)}
                                title="Delete expense"
                                className="inline-flex items-center justify-center w-8 h-8 bg-[#B91C1C]/10 hover:bg-[#B91C1C]/20 text-[#B91C1C] rounded-md transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-[#FAFAFA] border-t border-black/10">
                        <td
                          colSpan={4}
                          className="p-3 text-[10px] font-black text-[#000000] uppercase tracking-wider text-right"
                        >
                          Total ({expensePeriod})
                        </td>
                        <td className="p-3 text-right text-sm font-black text-[#B91C1C] whitespace-nowrap">
                          − ₹
                          {expenseStats.total.toLocaleString("en-IN", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Order Details Modal */}
        {selectedOrder && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
            <div className="bg-[#FFFFFF] rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
              {/* Modal Header */}
              <div className="p-6 border-b border-black/10 flex justify-between items-center bg-[#FFFFFF]">
                <div>
                  <h3 className="text-xl font-bold text-[#000000]">
                    Order Details
                  </h3>
                  <p className="text-sm text-[#000000] font-medium mt-1">
                    {selectedOrder.id}
                  </p>
                </div>
                <button
                  onClick={() => setSelectedOrder(null)}
                  className="p-2 hover:bg-black/10 rounded-full transition-colors group cursor-pointer"
                >
                  <X className="w-5 h-5 text-[#000000] group-hover:text-tertiary transition-colors" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-6 overflow-y-auto">
                <div className="grid grid-cols-2 gap-6 mb-8">
                  <div>
                    <div className="text-[10px] font-bold text-[#000000] uppercase tracking-wider mb-1">
                      Customer Name
                    </div>
                    <div className="text-sm font-semibold text-[#000000]">
                      {selectedOrder.customerName}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold text-[#000000] uppercase tracking-wider mb-1">
                      Contact Number
                    </div>
                    <div className="text-sm font-semibold text-[#000000]">
                      {selectedOrder.customerPhone || "N/A"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold text-[#000000] uppercase tracking-wider mb-1">
                      Address
                    </div>
                    <div className="text-sm font-semibold text-[#000000]">
                      {selectedOrder.customerAddress || "N/A"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold text-[#000000] uppercase tracking-wider mb-1">
                      Order Source
                    </div>
                    <div className="text-sm font-semibold text-[#000000]">
                      {selectedOrder.source}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold text-[#000000] uppercase tracking-wider mb-1">
                      Bill Type
                    </div>
                    <span
                      className={`inline-block text-[10px] font-black uppercase tracking-wider px-2 py-1 rounded ${selectedOrder.isGst ? "bg-[var(--accent)]/10 text-[var(--accent)]" : "bg-black/5 text-[#111827]"}`}
                    >
                      {selectedOrder.isGst ? "GST Invoice" : "Non-GST Bill"}
                    </span>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold text-[#000000] uppercase tracking-wider mb-1">
                      Date & Time
                    </div>
                    <div className="text-sm font-semibold text-[#000000]">
                      {new Date(selectedOrder.date).toLocaleString()}
                    </div>
                  </div>
                </div>

                <div className="mb-4 text-[11px] font-bold text-[#000000] uppercase tracking-[0.1em] border-b border-black/10 pb-2">
                  Order Items
                </div>
                <div className="space-y-3 mb-8">
                  {selectedOrder.items.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex justify-between items-center"
                    >
                      <div>
                        <div className="text-sm font-bold text-[#000000]">
                          {item.name}
                        </div>
                        {item.desc && (
                          <div className="text-[10px] text-[#000000] font-medium">
                            {item.desc}
                          </div>
                        )}
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-bold text-[#000000]">
                          ₹{(item.price * item.qty).toLocaleString()}
                        </div>
                        <div className="text-[10px] text-[#000000] font-medium">
                          {item.qty} x ₹{item.price.toLocaleString()}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="border-t border-black/10 pt-4 space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-[#000000] font-semibold">
                      Subtotal
                    </span>
                    <span className="text-[#000000] font-bold">
                      ₹{selectedOrder.subtotal.toLocaleString()}
                    </span>
                  </div>
                  {selectedOrder.discount > 0 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-[#000000] font-semibold">
                        Discount
                      </span>
                      <span className="text-[#27272A] font-bold">
                        -₹{selectedOrder.discount.toLocaleString()}
                      </span>
                    </div>
                  )}
                  {(selectedOrder.gstAmount ?? 0) > 0 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-[#000000] font-semibold">
                        GST ({selectedOrder.gstPercentage ?? 0}%)
                      </span>
                      <span className="text-[#000000] font-bold">
                        ₹{(selectedOrder.gstAmount ?? 0).toLocaleString()}
                      </span>
                    </div>
                  )}
                  {selectedOrder.deliveryFee > 0 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-[#000000] font-semibold">
                        Delivery Fee
                      </span>
                      <span className="text-[#000000] font-bold">
                        ₹{selectedOrder.deliveryFee.toLocaleString()}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-lg pt-2 mt-2 border-t border-transparent">
                    <span className="text-[#000000] font-black uppercase tracking-tight">
                      Total{" "}
                    </span>
                    <span className="text-[var(--accent)] font-black">
                      ₹{selectedOrder.grandTotal.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Invoice Modal */}
        {(activeInvoiceId || activeAdvanceBillId) && (() => {
          const previewId = activeAdvanceBillId ?? activeInvoiceId;
          const previewPath = activeAdvanceBillId
            ? `/advance/${activeAdvanceBillId}`
            : `/invoice/${activeInvoiceId}`;
          const closePreview = () => {
            setActiveInvoiceId(null);
            setActiveAdvanceBillId(null);
          };
          return (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[400] flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150">
            <div className="bg-white rounded-xl shadow-2xl w-full max-w-4xl h-[92vh] sm:h-[88vh] flex flex-col overflow-hidden border border-neutral-300 transform scale-100 animate-in zoom-in-95 duration-150">
              <div className="px-4 py-2.5 flex justify-between items-center bg-neutral-900 text-white border-b border-neutral-800 shrink-0">
                <h3 className="font-bold text-xs uppercase tracking-wider flex items-center gap-2 text-white">
                  <Printer className="w-3.5 h-3.5 text-neutral-300" />
                  <span>Invoice Preview • #{previewId}</span>
                </h3>
                <div className="flex items-center gap-2">
                  <a
                    href={previewPath}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] font-semibold text-neutral-300 hover:text-white px-2.5 py-1 bg-white/10 hover:bg-white/20 rounded transition-colors"
                  >
                    Open Full Page ↗
                  </a>
                  <button
                    onClick={closePreview}
                    className="w-7 h-7 flex items-center justify-center bg-white/10 hover:bg-white/20 text-white rounded transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="flex-1 w-full bg-neutral-100 overflow-hidden relative">
                <iframe
                  src={`${previewPath}?embed=true`}
                  className="w-full h-full border-none absolute inset-0"
                  title={`Invoice ${previewId}`}
                />
              </div>
            </div>
          </div>
          );
        })()}

        {/* Print Settings Modal */}
        {printModalData && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[500] flex items-center justify-center p-4 animate-in fade-in duration-200">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden transform scale-100 animate-in zoom-in-95 duration-200">
              <div className="bg-neutral-900 px-5 py-4 flex items-center justify-between border-b border-neutral-800">
                <h3 className="font-bold text-white text-sm uppercase tracking-wider flex items-center gap-2">
                  <Printer className="w-4 h-4 text-neutral-300" />
                  Print Settings
                </h3>
                <button
                  onClick={() => setPrintModalData(null)}
                  className="w-7 h-7 flex items-center justify-center bg-white/10 hover:bg-white/20 text-white rounded transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-6 space-y-6">
                <div>
                  <label className="block text-xs font-black text-black uppercase tracking-wider mb-3">Printer Type</label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      onClick={() => setPrintPrefs({ ...printPrefs, paper: "thermal", size: printPrefs.size === "a4" || printPrefs.size === "a5" ? "80" : printPrefs.size })}
                      className={`flex flex-col items-center p-3 rounded-xl border-2 transition-all cursor-pointer ${printPrefs.paper === "thermal" ? "border-[var(--accent)] bg-[var(--accent)]/5 text-[var(--accent)]" : "border-neutral-200 hover:border-neutral-300 text-neutral-600"}`}
                    >
                      <span className="font-bold text-sm">Thermal Roll</span>
                    </button>
                    <button
                      onClick={() => setPrintPrefs({ ...printPrefs, paper: "a4", size: printPrefs.size === "58" || printPrefs.size === "80" ? "a4" : printPrefs.size })}
                      className={`flex flex-col items-center p-3 rounded-xl border-2 transition-all cursor-pointer ${printPrefs.paper === "a4" ? "border-[var(--accent)] bg-[var(--accent)]/5 text-[var(--accent)]" : "border-neutral-200 hover:border-neutral-300 text-neutral-600"}`}
                    >
                      <span className="font-bold text-sm">Sheet (A4/A5)</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-black text-black uppercase tracking-wider mb-3">Paper Size</label>
                  <div className="grid grid-cols-2 gap-3">
                    {printPrefs.paper === "thermal" ? (
                      <>
                        <button onClick={() => setPrintPrefs({ ...printPrefs, size: "58" })} className={`py-2 rounded-lg border-2 font-bold text-xs transition-all cursor-pointer ${printPrefs.size === "58" ? "border-[var(--accent)] bg-[var(--accent)]/5 text-[var(--accent)]" : "border-neutral-200 hover:border-neutral-300 text-neutral-600"}`}>58 mm</button>
                        <button onClick={() => setPrintPrefs({ ...printPrefs, size: "80" })} className={`py-2 rounded-lg border-2 font-bold text-xs transition-all cursor-pointer ${printPrefs.size === "80" ? "border-[var(--accent)] bg-[var(--accent)]/5 text-[var(--accent)]" : "border-neutral-200 hover:border-neutral-300 text-neutral-600"}`}>80 mm</button>
                      </>
                    ) : (
                      <>
                        <button onClick={() => setPrintPrefs({ ...printPrefs, size: "a4" })} className={`py-2 rounded-lg border-2 font-bold text-xs transition-all cursor-pointer ${printPrefs.size === "a4" ? "border-[var(--accent)] bg-[var(--accent)]/5 text-[var(--accent)]" : "border-neutral-200 hover:border-neutral-300 text-neutral-600"}`}>A4 Sheet</button>
                        <button onClick={() => setPrintPrefs({ ...printPrefs, size: "a5" })} className={`py-2 rounded-lg border-2 font-bold text-xs transition-all cursor-pointer ${printPrefs.size === "a5" ? "border-[var(--accent)] bg-[var(--accent)]/5 text-[var(--accent)]" : "border-neutral-200 hover:border-neutral-300 text-neutral-600"}`}>A5 Sheet</button>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <div className="bg-neutral-50 px-6 py-4 flex justify-end border-t border-neutral-200 gap-3">
                <button
                  onClick={() => setPrintModalData(null)}
                  className="px-5 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider text-neutral-600 hover:bg-neutral-200 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    localStorage.setItem("maaviks_print_prefs", JSON.stringify(printPrefs));
                    const baseUrl = printModalData.type === "invoice" ? `/invoice/${printModalData.id}` : `/advance/${printModalData.id}`;
                    window.open(`${baseUrl}?print=true&paper=${printPrefs.paper}&size=${printPrefs.size}`, "_blank");
                    setPrintModalData(null);
                  }}
                  className="px-6 py-2.5 rounded-xl font-black text-xs uppercase tracking-wider bg-[var(--accent)] hover:bg-[#254659] text-white shadow-md transition-all cursor-pointer flex items-center gap-2"
                >
                  <Printer className="w-4 h-4" />
                  Print Now
                </button>
              </div>
            </div>
          </div>
        )}



        {/* ── Settings tab (admin only) ─────────────────────────────── */}
        {role === "admin" && activeTab === "settings" && (
          <SettingsPanel
            shop={shopSettings}
            onSaved={applyShopSettings}
          />
        )}

        {/* Classy Footer */}
        <footer className="mt-auto pt-10 pb-2 border-t border-black/10 flex flex-col md:flex-row justify-between items-center text-[10px] text-[#000000] font-semibold uppercase tracking-wider gap-4">
          <div className="text-[#000000]">
            © {new Date().getFullYear()} All Rights Reserved. {shopSettings.shop_name}.
          </div>
          <div>
            Powered By{" "}
            <a
              href="https://www.cenexasystems.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--accent)] hover:underline font-bold transition-all"
            >
              Cenexa Systems
            </a>{" "}
            @2026
          </div>
          <div className="italic text-tertiary font-bold tracking-[0.15em] flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 bg-[var(--accent)] rounded-full"></span>
            {shopSettings.tagline || shopSettings.shop_name}
          </div>
        </footer>
      </main>
    </div>
  );
}
