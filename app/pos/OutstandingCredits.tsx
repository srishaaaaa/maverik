"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  IndianRupee,
  Loader2,
  MessageCircle,
  Printer,
  Search,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { settleCredit, updateCreditDueDate } from "@/app/pos/actions";
import { istDate } from "@/lib/dates";

export type CreditBill = {
  id: string;
  customerName: string;
  customerPhone: string;
  grandTotal: number;
  date: string;
  creditDueDate?: string | null;
  creditPaidAt?: string | null;
  items: { name: string; qty: number; price: number }[];
};

type Props = {
  bills: CreditBill[];
  /** Staff can see and settle credits but cannot change due dates, export or delete. */
  isStaff: boolean;
  onView: (id: string) => void;
  /** Opens the bill itself, as the document icon does in Order History. */
  onViewInvoice: (id: string) => void;
  onPrint: (id: string) => void;
  onDelete: (id: string) => void;
  onChanged: () => Promise<void> | void;
  /** A bill was just marked as paid. */
  onSettled: (id: string, mode: Mode, split: Split) => void;
};

type Period = "all" | "today" | "week" | "month" | "year" | "custom";
type Mode = "CASH" | "GPAY" | "CARD" | "SPLIT";
type Split = { cash: number; gpay: number; card: number };

const MODE_LABEL: Record<Mode, string> = { CASH: "Cash", GPAY: "QR / GPay", CARD: "Card", SPLIT: "Split" };

const money = (n: number) =>
  `₹${Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const showDate = (value?: string | null) => {
  if (!value) return "—";
  const d = new Date(value);
  return isNaN(d.getTime())
    ? value
    : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
};

/** Whole days past the due date (0 = due today, negative = still to come). */
const daysOverdue = (due?: string | null) =>
  due ? Math.round((Date.parse(istDate()) - Date.parse(due.slice(0, 10))) / 86_400_000) : -1;

const periodStart = (period: Period): string => {
  const today = istDate();
  if (period === "today") return today;
  if (period === "month") return `${today.slice(0, 7)}-01`;
  if (period === "year") return `${today.slice(0, 4)}-01-01`;
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); // Monday
  return d.toISOString().slice(0, 10);
};

const inputCls =
  "w-full bg-white border border-black/10 focus:border-[var(--accent)] rounded-lg px-3 py-1.5 text-xs font-semibold text-black focus:outline-none";
const labelCls = "block text-[9px] font-bold text-black uppercase tracking-wider mb-1";
const iconBtn = "w-8 h-8 rounded-md flex items-center justify-center hover:brightness-95 cursor-pointer shrink-0";

export default function OutstandingCredits({ bills, isStaff, onView, onViewInvoice, onPrint, onDelete, onChanged, onSettled }: Props) {
  const [view, setView] = useState<"outstanding" | "settled">("outstanding");
  const [qId, setQId] = useState("");
  const [qName, setQName] = useState("");
  const [qPhone, setQPhone] = useState("");
  const [period, setPeriod] = useState<Period>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [settling, setSettling] = useState<CreditBill | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const has = (v: string, q: string) => !q.trim() || (v || "").toLowerCase().includes(q.trim().toLowerCase());
  const filtered = bills.filter((b) => {
    const day = istDate(b.date);
    if (period === "custom") {
      if ((from && day < from) || (to && day > to)) return false;
    } else if (period !== "all" && day < periodStart(period)) return false;
    return has(b.id, qId) && has(b.customerName, qName) && has(b.customerPhone, qPhone);
  });
  const outstanding = filtered
    .filter((b) => !b.creditPaidAt)
    .sort((a, b) => (a.creditDueDate || "").localeCompare(b.creditDueDate || ""));
  const settled = filtered
    .filter((b) => b.creditPaidAt)
    .sort((a, b) => (b.creditPaidAt || "").localeCompare(a.creditPaidAt || ""));
  const rows = view === "outstanding" ? outstanding : settled;

  const sum = (list: CreditBill[]) => list.reduce((t, b) => t + b.grandTotal, 0);
  const overdue = outstanding.filter((b) => daysOverdue(b.creditDueDate) > 0);

  const cards = [
    { label: "Amount Received", value: money(sum(settled)), sub: `${settled.length} settled bills`, icon: <CheckCircle2 className="w-5 h-5 text-[#16A34A]" />, tone: "bg-[#DCFCE7]" },
    { label: "Outstanding Balance", value: money(sum(outstanding)), sub: `${outstanding.length} pending credit bills`, icon: <IndianRupee className="w-5 h-5 text-[#B45309]" />, tone: "bg-[#FEF3C7]" },
    { label: "Total Credit Billed", value: money(sum(filtered)), sub: `${filtered.length} total bills`, icon: <Wallet className="w-5 h-5 text-[#2563EB]" />, tone: "bg-[#DBEAFE]" },
    { label: "Overdue Amount", value: money(sum(overdue)), sub: `${overdue.length} overdue bills`, icon: <AlertTriangle className="w-5 h-5 text-[#DC2626]" />, tone: "bg-[#FEE2E2]" },
  ];

  const changeDueDate = async (bill: CreditBill, date: string) => {
    if (!date || date === bill.creditDueDate) return;
    setBusyId(bill.id);
    try {
      await updateCreditDueDate(bill.id, date);
      await onChanged();
    } catch (err) {
      console.error("Due date update failed:", err);
      alert("Could not change the due date.");
    } finally {
      setBusyId(null);
    }
  };

  const remind = (b: CreditBill) => {
    const phone = (b.customerPhone || "").replace(/\D/g, "").slice(-10);
    if (phone.length !== 10) return alert("No valid phone number for this customer.");
    const text = b.creditPaidAt
      ? `Hello ${b.customerName},\nWe have received your payment of ${money(b.grandTotal)} for invoice #${b.id}.\n${window.location.origin}/invoice/${b.id}\nThank you!`
      : `Hello ${b.customerName},\nThis is a friendly reminder about your pending credit invoice #${b.id} for ${money(b.grandTotal)}. The payment is due on ${showDate(b.creditDueDate)}.\n${window.location.origin}/invoice/${b.id}\nThank you!`;
    window.open(`https://api.whatsapp.com/send?phone=91${phone}&text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  };

  const exportCsv = () => {
    if (rows.length === 0) return alert("No credit bills to download for these filters.");
    const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const lines = [
      ["Invoice No", "Sale Date", "Customer Name", "Phone", "Items", "Amount", "Due Date", "Days Overdue", "Status", "Paid On"],
      ...rows.map((b) => {
        const late = b.creditPaidAt ? 0 : Math.max(0, daysOverdue(b.creditDueDate));
        return [
          b.id,
          showDate(b.date),
          b.customerName,
          b.customerPhone,
          b.items.map((i) => `${i.name} x ${i.qty}`).join("; "),
          b.grandTotal.toFixed(2),
          showDate(b.creditDueDate),
          late || "",
          b.creditPaidAt ? "Settled" : late > 0 ? "Overdue" : "Outstanding",
          b.creditPaidAt ? showDate(b.creditPaidAt) : "",
        ];
      }),
    ];
    const csv = String.fromCharCode(0xfeff) + lines.map((r) => r.map(cell).join(",")).join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.download = `${view}-credits-${istDate()}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <div className="flex-1 flex flex-col max-w-[1400px] mx-auto w-full pb-8 pr-2 animate-in fade-in duration-300">
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 mb-6">
        <div>
          <h2 className="text-[28px] font-black text-black tracking-tight whitespace-nowrap">Outstanding Credits</h2>
          <p className="text-xs text-black font-semibold mt-1">Track credit bills, payment dues and settlements</p>
        </div>
        <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 w-full lg:w-auto">
          <div className="flex flex-wrap items-center bg-white border border-black/10 rounded-xl p-1 gap-1">
            <span className="text-[9px] font-bold uppercase tracking-wider px-1.5">Period:</span>
            {(["all", "today", "week", "month", "year"] as const).map((p) => (
              <button
                key={p}
                onClick={() => {
                  setPeriod(p);
                  setFrom("");
                  setTo("");
                }}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap ${
                  period === p ? "bg-[var(--accent)] text-[var(--accent-on)] shadow-sm" : "text-black hover:bg-black/5"
                }`}
              >
                {p === "all" ? "All Time" : p === "today" ? "Today" : p === "week" ? "This Week" : p === "month" ? "This Month" : "This Year"}
              </button>
            ))}
          </div>
          <div className="flex items-center bg-white border border-black/10 rounded-xl px-2.5 py-1.5 gap-2 shrink-0">
            {(
              [
                ["From", from, setFrom],
                ["To", to, setTo],
              ] as const
            ).map(([label, value, set]) => (
              <label key={label} className="flex items-center gap-1">
                <span className="text-[9px] font-bold uppercase tracking-wider">{label}:</span>
                <input
                  type="date"
                  value={value}
                  onChange={(e) => {
                    setPeriod("custom");
                    set(e.target.value);
                  }}
                  className="text-xs font-bold bg-transparent border-none outline-none cursor-pointer w-[108px]"
                />
              </label>
            ))}
          </div>
          {!isStaff && (
            <button
              onClick={exportCsv}
              className="flex items-center gap-1.5 px-3 py-2 shrink-0 whitespace-nowrap border-2 border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-on)] rounded-xl text-xs font-black uppercase tracking-wider cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {cards.map((c) => (
          <div key={c.label} className="bg-white border border-black/10 rounded-xl p-4 shadow-sm flex justify-between items-center gap-3">
            <div>
              <p className="text-[10px] font-bold text-[var(--accent-strong)] uppercase tracking-wider">{c.label}</p>
              <p className="text-xl font-black text-black tabular-nums">{c.value}</p>
              <p className="text-[10px] font-semibold text-black/50">{c.sub}</p>
            </div>
            <span className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${c.tone}`}>{c.icon}</span>
          </div>
        ))}
      </div>

      <div className="bg-white border-2 border-black/10 rounded-xl p-4 mb-6 shadow-sm grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
        <label>
          <span className={labelCls}>Search Invoice No</span>
          <span className="relative block">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={qId} onChange={(e) => setQId(e.target.value)} placeholder="e.g. INV-..." className={`${inputCls} pl-8`} />
          </span>
        </label>
        <label>
          <span className={labelCls}>Customer Name</span>
          <input value={qName} onChange={(e) => setQName(e.target.value)} placeholder="Search name..." className={inputCls} />
        </label>
        <label>
          <span className={labelCls}>Customer Phone</span>
          <input value={qPhone} onChange={(e) => setQPhone(e.target.value)} placeholder="Search phone..." className={inputCls} />
        </label>
        <label>
          <span className={labelCls}>Credit Status</span>
          <select value={view} onChange={(e) => setView(e.target.value as "outstanding" | "settled")} className={`${inputCls} cursor-pointer`}>
            <option value="outstanding">Outstanding ({outstanding.length})</option>
            <option value="settled">Settled History ({settled.length})</option>
          </select>
        </label>
      </div>

      <div className="bg-white border-2 border-black/10 rounded-xl shadow-sm overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-black/10">
              {["Invoice #", "Customer", "Sale Date", view === "outstanding" ? "Due Date" : "Settled On", "Amount"].map((h) => (
                <th key={h} className="px-3 py-4 text-[10px] font-bold uppercase tracking-widest whitespace-nowrap">{h}</th>
              ))}
              <th className="px-3 py-4 text-[10px] font-bold uppercase tracking-widest text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-10 text-center text-sm font-semibold text-black/45">
                  {view === "outstanding" ? "No outstanding credit bills." : "No settled credit bills yet."}
                </td>
              </tr>
            ) : (
              rows.map((b) => {
                const late = daysOverdue(b.creditDueDate);
                return (
                  <tr key={b.id} className="border-b border-black/5 hover:bg-[var(--accent-softer)]">
                    <td className="px-3 py-4 text-xs font-semibold whitespace-nowrap">{b.id}</td>
                    <td className="px-3 py-4 text-xs font-bold">
                      {b.customerName}
                      <span className="block text-[10px] font-mono text-black/60">{b.customerPhone || "—"}</span>
                    </td>
                    <td className="px-3 py-4 text-xs font-bold whitespace-nowrap">{showDate(b.date)}</td>
                    <td className="px-3 py-4 text-xs font-bold whitespace-nowrap">
                      {view === "settled" ? (
                        <span className="px-2 py-1 rounded-md bg-emerald-50 text-emerald-700">Paid on {showDate(b.creditPaidAt)}</span>
                      ) : (
                        <span className="flex items-center gap-2">
                          <input
                            type="date"
                            value={b.creditDueDate || ""}
                            disabled={isStaff || busyId === b.id}
                            title={isStaff ? "Only admin can change the due date" : "Change due date"}
                            aria-label={`Due date for ${b.id}`}
                            onChange={(e) => changeDueDate(b, e.target.value)}
                            className={`w-[124px] border rounded-lg px-2 py-1 text-xs font-bold outline-none cursor-pointer disabled:cursor-default ${
                              late > 0 ? "bg-rose-50 text-rose-700 border-rose-300" : late === 0 ? "bg-amber-50 text-amber-800 border-amber-300" : "bg-white border-black/10"
                            }`}
                          />
                          {late >= 0 && (
                            <span className={`text-[10px] font-black px-1.5 py-0.5 rounded ${late > 0 ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800"}`}>
                              {late > 0 ? `${late}d overdue` : "today"}
                            </span>
                          )}
                        </span>
                      )}
                    </td>
                    <td className={`px-3 py-4 text-sm font-black whitespace-nowrap ${view === "outstanding" ? "text-rose-600" : "text-black"}`}>
                      {money(b.grandTotal)}
                    </td>
                    <td className="px-3 py-4">
                      <div className="flex items-center justify-end gap-1.5">
                        <button onClick={() => onViewInvoice(b.id)} title="View invoice" aria-label="View invoice" className={`${iconBtn} bg-[var(--accent-wash)] text-[var(--accent-strong)]`}>
                          <FileText className="w-4 h-4" />
                        </button>
                        <button onClick={() => onView(b.id)} title="View order details" aria-label="View order details" className={`${iconBtn} bg-black/5`}>
                          <Eye className="w-4 h-4" />
                        </button>
                        <button onClick={() => onPrint(b.id)} title="Print" aria-label="Print" className={`${iconBtn} bg-[var(--accent-wash)] text-[var(--accent-strong)]`}>
                          <Printer className="w-4 h-4" />
                        </button>
                        <button onClick={() => remind(b)} title="Send on WhatsApp" aria-label="Send on WhatsApp" className={`${iconBtn} bg-emerald-50 text-emerald-700`}>
                          <MessageCircle className="w-4 h-4" />
                        </button>
                        {!isStaff && (
                          <button onClick={() => onDelete(b.id)} title="Delete" aria-label="Delete" className={`${iconBtn} bg-red-50 text-red-600`}>
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                        {view === "outstanding" && (
                          <button
                            onClick={() => setSettling(b)}
                            className="ml-1 h-8 px-3 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-strong)] text-[var(--accent-on)] text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Mark as Paid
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

      {settling && (
        <SettleModal
          bill={settling}
          onClose={() => setSettling(null)}
          onDone={async (mode, split) => {
            const id = settling.id;
            setSettling(null);
            onSettled(id, mode, split);
            await onChanged();
          }}
        />
      )}
    </div>
  );
}

function SettleModal({ bill, onClose, onDone }: { bill: CreditBill; onClose: () => void; onDone: (mode: Mode, split: Split) => Promise<void> }) {
  const [mode, setMode] = useState<Mode>("CASH");
  const [parts, setParts] = useState({ cash: "", gpay: "", card: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const entered = (Number(parts.cash) || 0) + (Number(parts.gpay) || 0) + (Number(parts.card) || 0);
  const diff = Math.round((bill.grandTotal - entered) * 100) / 100;
  const splitOk = mode !== "SPLIT" || diff === 0;

  const confirm = async () => {
    setBusy(true);
    setError("");
    try {
      const split =
        mode === "SPLIT"
          ? { cash: Number(parts.cash) || 0, gpay: Number(parts.gpay) || 0, card: Number(parts.card) || 0 }
          : { cash: 0, gpay: 0, card: 0 };
      const result = await settleCredit(bill.id, mode, split);
      if (!result.ok) return setError(result.error);
      await onDone(mode, split);
    } catch (err) {
      console.error("Could not settle credit:", err);
      setError("Could not record the payment. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[400] flex items-center justify-center p-3 bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-5 space-y-4 max-h-[94vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between items-start border-b border-black/10 pb-3">
          <div>
            <h3 className="text-xl font-black tracking-tight">Collect credit payment</h3>
            <p className="text-xs font-mono font-bold text-[var(--accent-strong)]">#{bill.id} · {bill.customerName}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="w-8 h-8 rounded-lg hover:bg-black/5 flex items-center justify-center cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="rounded-xl border border-black/10 divide-y divide-black/5 max-h-32 overflow-y-auto">
          {bill.items.map((i, k) => (
            <div key={k} className="flex justify-between px-3 py-2 text-xs">
              <span className="font-bold">{i.name} <span className="text-black/40">× {i.qty}</span></span>
              <span className="font-black">{money(i.price * i.qty)}</span>
            </div>
          ))}
        </div>

        <div className="bg-amber-50 border border-amber-300 rounded-lg p-3 flex justify-between items-center">
          <span className="text-xs font-bold text-amber-900">
            Balance due (on credit)
            <span className="block text-[10px] font-semibold">Due {showDate(bill.creditDueDate)}</span>
          </span>
          <span className="text-lg font-black text-amber-900">{money(bill.grandTotal)}</span>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {(Object.keys(MODE_LABEL) as Mode[]).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={`py-2 rounded-lg text-[10px] font-black uppercase tracking-wider border cursor-pointer ${
                mode === m ? "bg-[var(--accent)] text-[var(--accent-on)] border-[var(--accent)]" : "bg-white border-black/10"
              }`}
            >
              {MODE_LABEL[m]}
            </button>
          ))}
        </div>

        {mode === "SPLIT" && (
          <div>
            <div className="grid grid-cols-3 gap-2">
              {(["cash", "gpay", "card"] as const).map((k) => (
                <label key={k}>
                  <span className={labelCls}>{k === "gpay" ? "QR / GPay" : k} ₹</span>
                  <input type="number" min="0" value={parts[k]} onChange={(e) => setParts({ ...parts, [k]: e.target.value })} className={inputCls} />
                </label>
              ))}
            </div>
            <p className={`mt-1 text-[11px] font-bold ${diff === 0 ? "text-emerald-600" : "text-rose-600"}`}>
              {diff === 0 ? "Split matches the balance" : diff > 0 ? `${money(diff)} still short` : `${money(-diff)} extra`}
            </p>
          </div>
        )}

        {error && <p role="alert" className="text-xs font-semibold text-red-700 bg-red-50 rounded-lg px-3 py-2">{error}</p>}

        <div className="grid grid-cols-2 gap-2">
          <button onClick={onClose} className="py-2.5 rounded-lg border border-black/15 text-[10px] font-bold uppercase tracking-wider cursor-pointer">
            Cancel
          </button>
          <button
            onClick={confirm}
            disabled={busy || !splitOk}
            className="py-2.5 rounded-lg bg-[var(--accent)] text-[var(--accent-on)] text-[10px] font-bold uppercase tracking-wider disabled:opacity-40 inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Confirm Payment
          </button>
        </div>
      </div>
    </div>
  );
}
