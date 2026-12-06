import { dbStore } from "@/lib/dbStore";
import { getShopSettings, shopLogoSrc, formatPhone } from "@/lib/shopSettings";
import { ArrowLeft, FileText } from "lucide-react";
import Link from "next/link";
import { AdvanceReceiptActions } from "./AdvanceReceiptActions";
import { advanceCharges } from "@/lib/advanceCharges";
import { numberToWords } from "@/lib/numberToWords";

export default async function AdvanceReceiptPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const isEmbed = resolvedSearchParams.embed === "true";
  const autoPrint = resolvedSearchParams.print === "true";
  const paper = resolvedSearchParams.paper || "a4";
  const size = resolvedSearchParams.size || "a4";

  const advance = await dbStore.getAdvanceOrder(id);
  const shop = await getShopSettings();
  const shopLogo = shopLogoSrc(shop);
  const shopPhone = formatPhone(shop.phone);

  if (!advance) {
    return (
      <div className="min-h-screen bg-zinc-50 flex flex-col items-center justify-center p-6 text-center font-sans text-zinc-800">
        <div className="w-12 h-12 rounded-lg border border-zinc-200 bg-white flex items-center justify-center mb-3 text-zinc-500 shadow-xs">
          <FileText className="w-6 h-6" />
        </div>
        <h1 className="text-base font-semibold text-zinc-900 mb-1">
          Advance Order Not Found
        </h1>
        <p className="text-xs text-zinc-500 max-w-sm mb-5">
          The requested advance order #{id} could not be found.
        </p>
        <Link
          href="/pos"
          className="inline-flex items-center gap-2 px-4 py-2 bg-zinc-900 hover:bg-zinc-800 rounded-md text-white font-medium text-xs transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Dashboard
        </Link>
      </div>
    );
  }

  const charges = advanceCharges(advance);
  const totalNum = Number(advance.total_amount) || 0;
  const depositNum = Number(advance.deposit_amount) || 0;
  const balanceNum = Math.max(0, totalNum - depositNum);
  const modeLabel = (mode: string | null | undefined) =>
    mode === "SPLIT"
      ? "Split"
      : mode === "GPAY"
        ? "QR / GPay"
        : mode === "CARD"
          ? "Card"
          : "Cash";
  const depositLabel = modeLabel(advance.deposit_payment_mode);

  // A completed advance is billed as paid in full. The final invoice holds what
  // was actually collected, including any discount given on the balance.
  const isCompleted = advance.status === "COMPLETED";
  const finalOrder =
    isCompleted && advance.finalized_order_id
      ? await dbStore.getOrderWithRelations(advance.finalized_order_id)
      : null;
  const finalTotalNum = finalOrder ? Number(finalOrder.grand_total) || 0 : totalNum;
  const balanceDiscountNum = Math.max(0, totalNum - finalTotalNum);
  const balancePaidNum = Math.max(0, finalTotalNum - depositNum);
  const balancePaidLabel = modeLabel(finalOrder?.payment_mode);

  const fmt = (n: number) =>
    n.toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const formattedDate = new Date(advance.created_at).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });

  const deliveryDate = advance.delivery_date
    ? new Date(advance.delivery_date).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kolkata",
      })
    : null;

  const halfGstRate = charges.gstPercentage / 2;
  const halfGstAmount = charges.gstAmount / 2;
  const totalQty = advance.items.reduce((s, i) => s + (Number(i.quantity) || 0), 0);
  const hasBank = !!(shop.bank_name || shop.bank_account || shop.bank_ifsc || shop.bank_branch);
  const terms = (shop.invoice_terms || "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  const instagramHandle = shop.instagram_url
    ? shop.instagram_url.replace(/^https?:\/\/(www\.)?instagram\.com\//i, "@").replace(/\/$/, "")
    : "";
  const formattedTime = new Date(advance.created_at).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
  const dueLabel = isCompleted ? "Total Paid" : "Balance Due";
  const dueNum = isCompleted ? depositNum + balancePaidNum : balanceNum;

  return (
    <div
      className={`min-h-screen bg-zinc-100/70 text-zinc-900 font-sans ${
        isEmbed ? "p-2 sm:p-4" : "py-8 px-3 sm:px-6"
      } flex flex-col items-center print:bg-white print:p-0 print:m-0`}
    >
      <style>{`
        @media print {
          @page {
            size: ${
              paper === "thermal"
                ? size === "58"
                  ? "58mm auto"
                  : "80mm auto"
                : size === "a5"
                  ? "A5 portrait"
                  : "A4 portrait"
            };
            margin: ${paper === "thermal" ? "3mm" : "0"};
          }
          html, body {
            background: #ffffff !important;
            color: #000000 !important;
            padding: 0 !important;
            margin: 0 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .print-hidden { display: none !important; }
          .invoice-sheet {
            border: none !important;
            box-shadow: none !important;
            max-width: 100% !important;
            width: 100% !important;
            padding: 0 !important;
          }
          /* A4 / A5: the page margin is 0 and the sheet pads itself, so the
             print dialog's margin setting can never push content off the paper. */
          .a4-sheet {
            padding: ${size === "a5" ? "8mm" : "12mm"} !important;
            min-height: ${size === "a5" ? "208mm" : "296mm"};
            box-sizing: border-box;
            display: flex;
            flex-direction: column;
            break-inside: avoid;
          }
          .a4-box { flex: 1; display: flex; flex-direction: column; }
          .a4-items { flex: 1; display: flex; flex-direction: column; }
          .a4-items table { flex: 1 1 auto; }
          .a4-filler { height: 100%; }
          .a4-filler td { height: auto !important; }
          .a4-box, .a4-box table { break-inside: avoid; }
        }
      `}</style>

      {!isEmbed && (
        <div className="w-full max-w-[760px] mb-4 print:hidden">
          <AdvanceReceiptActions
            advanceId={advance.id}
            customerName={advance.customer_name}
            customerPhone={advance.customer_phone}
            total={totalNum}
            deposit={depositNum}
            balance={balanceNum}
            autoPrint={autoPrint}
            shopName={shop.shop_name}
          />
        </div>
      )}

      {paper === "thermal" ? (
        <div className={`invoice-sheet bg-white mx-auto text-black font-mono leading-tight p-3 ${size === "58" ? "w-[260px]" : "w-[320px]"}`}>
          {/* Thermal Receipt Layout */}
          <div className="text-center pb-3 border-b border-dashed border-black/40 mb-3">
            <h1 className="text-xl font-bold tracking-tight">{shop.shop_name}</h1>
            {shop.address && <p className="text-[11px] mt-1">{shop.address}</p>}
            {shopPhone && <p className="text-[11px]">Ph: {shopPhone}</p>}
          </div>
          <div className="text-[11px] pb-3 border-b border-dashed border-black/40 mb-3 space-y-1">
            <div className="flex justify-between">
              <span className="font-bold">{isCompleted ? "ADVANCE ORDER BILL" : "ADVANCE RECEIPT"}</span>
            </div>
            <div className="flex justify-between">
              <span>No:</span>
              <span>#{advance.id}</span>
            </div>
            <div className="flex justify-between">
              <span>Date:</span>
              <span>{formattedDate}</span>
            </div>
            <div className="flex justify-between">
              <span>Status:</span>
              <span className="uppercase">{advance.status}</span>
            </div>
            {deliveryDate && (
              <div className="flex justify-between">
                <span>Delivery:</span>
                <span>{deliveryDate}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span>Customer:</span>
              <span className="font-semibold text-right">
                {advance.customer_name?.trim() ? advance.customer_name : "Counter Customer"}
              </span>
            </div>
            {advance.customer_phone && (
              <div className="flex justify-between">
                <span>Phone:</span>
                <span>{advance.customer_phone}</span>
              </div>
            )}
          </div>
          <div className="text-[11px] w-full">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-dashed border-black/40">
                  <th className="py-1 font-bold">Item</th>
                  <th className="py-1 font-bold text-center">Qty</th>
                  <th className="py-1 font-bold text-right">Amt</th>
                </tr>
              </thead>
              <tbody className="align-top">
                {advance.items.map((item, i) => (
                  <tr key={i} className="border-b border-dashed border-black/15">
                    <td className="py-1.5 pr-1 font-semibold">{item.snapshot_name}</td>
                    <td className="py-1.5 text-center">{item.quantity}</td>
                    <td className="py-1.5 text-right font-medium">
                      {fmt((Number(item.snapshot_price) || 0) * item.quantity)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="text-[11px] py-3 border-b border-dashed border-black/40 mb-3 space-y-1.5">
            {(charges.discountAmount > 0 || charges.gstAmount > 0 || charges.deliveryFee > 0) && (
              <>
                <div className="flex justify-between">
                  <span>Subtotal:</span>
                  <span>{fmt(charges.subtotal)}</span>
                </div>
                {charges.discountAmount > 0 && (
                  <div className="flex justify-between">
                    <span>Discount:</span>
                    <span>-{fmt(charges.discountAmount)}</span>
                  </div>
                )}
                {charges.gstAmount > 0 && (
                  <div className="flex justify-between">
                    <span>GST ({charges.gstPercentage}%):</span>
                    <span>{fmt(charges.gstAmount)}</span>
                  </div>
                )}
                {charges.deliveryFee > 0 && (
                  <div className="flex justify-between">
                    <span>Delivery:</span>
                    <span>{fmt(charges.deliveryFee)}</span>
                  </div>
                )}
              </>
            )}
            <div className="flex justify-between font-bold">
              <span>Order Total:</span>
              <span>{fmt(totalNum)}</span>
            </div>
            {isCompleted ? (
              <>
                {balanceDiscountNum > 0 && (
                  <div className="flex justify-between">
                    <span>Disc. at Delivery:</span>
                    <span>-{fmt(balanceDiscountNum)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>Advance ({depositLabel}):</span>
                  <span>{fmt(depositNum)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Balance ({balancePaidLabel}):</span>
                  <span>{fmt(balancePaidNum)}</span>
                </div>
                <div className="flex justify-between text-[14px] font-black mt-2 pt-1 border-t border-dashed border-black/40">
                  <span>TOTAL PAID:</span>
                  <span>₹{fmt(depositNum + balancePaidNum)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Balance Due:</span>
                  <span>{fmt(0)}</span>
                </div>
              </>
            ) : (
              <>
                <div className="flex justify-between">
                  <span>Deposit ({depositLabel}):</span>
                  <span>-{fmt(depositNum)}</span>
                </div>
                <div className="flex justify-between text-[14px] font-black mt-2 pt-1 border-t border-dashed border-black/40">
                  <span>BALANCE DUE:</span>
                  <span>₹{fmt(balanceNum)}</span>
                </div>
              </>
            )}
          </div>
          <div className="text-[10px] space-y-0.5 mb-3">
            {isCompleted ? (
              <>
                <p>Delivered and paid in full.</p>
                {finalOrder && <p>Final invoice: #{finalOrder.id}</p>}
              </>
            ) : (
              <>
                <p>Advance deposit receipt, not a tax invoice.</p>
                <p>Balance payable on or before delivery.</p>
              </>
            )}
            {advance.notes && <p className="pt-1">Notes: {advance.notes}</p>}
          </div>
          <div className="text-[11px] text-center pt-2 font-semibold italic">
            Thank you for your business!
          </div>
        </div>
      ) : (
        <div className="invoice-sheet a4-sheet w-full max-w-[794px] bg-white border border-zinc-200/80 shadow-xs rounded-sm p-5 sm:p-8 text-zinc-900 print:border-none print:shadow-none print:p-0 print:rounded-none">
          {/* Title bar */}
          <div className="grid grid-cols-3 items-end mb-1.5">
            <span />
            <h1 className="text-center text-[13px] font-extrabold tracking-[0.25em] uppercase text-[var(--accent)] whitespace-nowrap">
              {isCompleted ? "Advance Order Bill" : "Advance Receipt"}
            </h1>
            <span className="text-right text-[9px] font-bold uppercase tracking-wider text-zinc-500">
              Original for Recipient
            </span>
          </div>

          <div className="a4-box border border-zinc-400 text-[11px] leading-snug">
            {/* Shop + receipt details */}
            <div className="grid grid-cols-1 sm:grid-cols-[1.35fr_1fr] border-b border-zinc-400">
              <div className="flex items-start gap-3 p-3 border-b sm:border-b-0 sm:border-r border-zinc-400">
                <img src={shopLogo} alt={shop.shop_name} className="w-16 h-16 shrink-0 object-contain" />
                <div className="space-y-0.5 min-w-0">
                  <p className="text-[15px] font-extrabold uppercase tracking-tight text-[var(--accent)]">{shop.shop_name}</p>
                  {charges.gstAmount > 0 && (
                    <p className="font-bold">
                      GSTIN: <span className="font-mono">{shop.gstin || "—"}</span>
                    </p>
                  )}
                  {shop.address && (
                    <p>
                      <span className="font-semibold">Address:</span> {shop.address}
                    </p>
                  )}
                  {shopPhone && (
                    <p>
                      <span className="font-semibold">Mobile:</span> {shopPhone}
                    </p>
                  )}
                  {shop.email && (
                    <p>
                      <span className="font-semibold">Email:</span> {shop.email}
                    </p>
                  )}
                  {instagramHandle && (
                    <p>
                      <span className="font-semibold">Instagram:</span> {instagramHandle}
                    </p>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 auto-rows-fr">
                {[
                  ["Deposit #", advance.id],
                  ["Order Date", `${formattedDate}, ${formattedTime}`],
                  ["Delivery Date", deliveryDate ?? "—"],
                  ["Status", advance.status],
                ].map(([label, value], i) => (
                  <div
                    key={label}
                    className={`p-3 border-zinc-400 ${i % 2 === 0 ? "border-r" : ""} ${i < 2 ? "border-b" : ""}`}
                  >
                    <p className="font-semibold text-zinc-500">{label}:</p>
                    <p className="font-bold break-all">{value}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Customer */}
            <div className="p-3 border-b border-zinc-400 space-y-0.5">
              <p className="font-bold">Customer Details:</p>
              <p className="font-bold uppercase">
                {advance.customer_name?.trim() ? advance.customer_name : "Counter Customer"}
              </p>
              {advance.customer_phone && <p>Mobile: +91 {advance.customer_phone}</p>}
              {advance.customer_address && (
                <p className="max-w-sm">
                  <span className="font-semibold">Address:</span> {advance.customer_address}
                </p>
              )}
            </div>

            {/* Items */}
            <div className="a4-items">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-[var(--accent-wash)] text-[10px] font-bold">
                  <th className="p-2 w-8 text-center border-b border-r border-zinc-400">#</th>
                  <th className="p-2 text-left border-b border-r border-zinc-400">Item</th>
                  <th className="p-2 w-24 text-right border-b border-r border-zinc-400">Rate / Item</th>
                  <th className="p-2 w-14 text-center border-b border-r border-zinc-400">Qty</th>
                  <th className="p-2 w-28 text-right border-b border-zinc-400">Amount</th>
                </tr>
              </thead>
              <tbody className="align-top">
                {advance.items.map((item, index) => {
                  const unit = Number(item.snapshot_price) || 0;
                  return (
                    <tr key={index}>
                      <td className="p-2 text-center border-r border-zinc-300">{index + 1}</td>
                      <td className="p-2 border-r border-zinc-300">
                        <p className="font-bold uppercase">{item.snapshot_name}</p>
                        {item.snapshot_desc && <p className="text-[10px] text-zinc-500">{item.snapshot_desc}</p>}
                      </td>
                      <td className="p-2 text-right font-mono border-r border-zinc-300">{fmt(unit)}</td>
                      <td className="p-2 text-center border-r border-zinc-300">{item.quantity}</td>
                      <td className="p-2 text-right font-mono font-bold">{fmt(unit * item.quantity)}</td>
                    </tr>
                  );
                })}
                {/* Filler keeps the column lines running down the page */}
                <tr aria-hidden="true" className="a4-filler">
                  {Array.from({ length: 5 }).map((_, i, arr) => (
                    <td
                      key={i}
                      style={{ height: `${Math.max(40, 200 - advance.items.length * 36)}px` }}
                      className={i < arr.length - 1 ? "border-r border-zinc-300" : ""}
                    />
                  ))}
                </tr>
              </tbody>
            </table>
            </div>

            {/* Count + totals */}
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_280px] border-t border-zinc-400">
              <div className="p-2 sm:border-r border-zinc-400 font-semibold text-zinc-600">
                Total Items / Qty : {advance.items.length} / {totalQty}
              </div>
              <div className="p-2 space-y-1">
                <div className="flex justify-between"><span>Sub Total</span><span className="font-mono">₹{fmt(charges.subtotal)}</span></div>
                {charges.discountAmount > 0 && (
                  <div className="flex justify-between">
                    <span>Discount{charges.discountType === "PERCENT" ? ` (${charges.discountValue}%)` : ""}</span>
                    <span className="font-mono">− ₹{fmt(charges.discountAmount)}</span>
                  </div>
                )}
                {charges.gstAmount > 0 && (
                  <>
                    <div className="flex justify-between"><span>CGST {halfGstRate}%</span><span className="font-mono">₹{fmt(halfGstAmount)}</span></div>
                    <div className="flex justify-between"><span>SGST {halfGstRate}%</span><span className="font-mono">₹{fmt(charges.gstAmount - halfGstAmount)}</span></div>
                  </>
                )}
                {charges.deliveryFee > 0 && (
                  <div className="flex justify-between"><span>Delivery Charges</span><span className="font-mono">₹{fmt(charges.deliveryFee)}</span></div>
                )}
                <div className="flex justify-between font-bold pt-1 border-t border-zinc-300"><span>Order Total</span><span className="font-mono">₹{fmt(totalNum)}</span></div>
                {isCompleted && balanceDiscountNum > 0 && (
                  <div className="flex justify-between"><span>Discount at Delivery</span><span className="font-mono">− ₹{fmt(balanceDiscountNum)}</span></div>
                )}
                <div className="flex justify-between text-emerald-700"><span>Advance Paid ({depositLabel})</span><span className="font-mono">₹{fmt(depositNum)}</span></div>
                {isCompleted && (
                  <div className="flex justify-between text-emerald-700"><span>Balance Paid ({balancePaidLabel})</span><span className="font-mono">₹{fmt(balancePaidNum)}</span></div>
                )}
                <div className="flex justify-between items-baseline pt-1.5 mt-1 border-t border-zinc-400">
                  <span className="text-[14px] font-extrabold">{dueLabel}</span>
                  <span className="font-mono text-[18px] font-extrabold text-[var(--accent)]">₹{fmt(dueNum)}</span>
                </div>
              </div>
            </div>

            <div className="px-2 py-1.5 border-t border-zinc-400">
              <span className="text-zinc-600">Order total (in words): </span>
              <span className="font-semibold">INR {numberToWords(totalNum)}.</span>
            </div>
            <div className="flex justify-end border-t border-zinc-400">
              <div className="w-full sm:w-[280px] flex justify-between px-2 py-1.5 font-bold sm:border-l border-zinc-400">
                <span>{isCompleted ? "Balance Due:" : "Balance Payable:"}</span>
                <span className="font-mono">₹{fmt(isCompleted ? 0 : balanceNum)}</span>
              </div>
            </div>

            {/* Bank / notes + signatory */}
            <div className="grid grid-cols-1 sm:grid-cols-2 border-t border-zinc-400">
              <div className="p-3 sm:border-r border-zinc-400 space-y-3">
                {hasBank && (
                  <div>
                    <p className="font-bold mb-1">Bank Details:</p>
                    <div className="grid grid-cols-[90px_1fr] gap-x-2 gap-y-0.5">
                      {shop.bank_name && (<><span className="text-zinc-600">Bank:</span><span className="font-semibold">{shop.bank_name}</span></>)}
                      {shop.bank_account && (<><span className="text-zinc-600">Account #:</span><span className="font-semibold font-mono">{shop.bank_account}</span></>)}
                      {shop.bank_ifsc && (<><span className="text-zinc-600">IFSC Code:</span><span className="font-semibold font-mono">{shop.bank_ifsc}</span></>)}
                      {shop.bank_branch && (<><span className="text-zinc-600">Branch:</span><span className="font-semibold">{shop.bank_branch}</span></>)}
                    </div>
                  </div>
                )}
                <div>
                  <p className="font-bold mb-1">Please Note:</p>
                  <ul className="list-disc pl-4 space-y-0.5 text-zinc-700">
                    {isCompleted ? (
                      <>
                        <li>This advance order has been delivered and paid in full.</li>
                        {finalOrder && <li>Final invoice: #{finalOrder.id}</li>}
                      </>
                    ) : (
                      <>
                        <li>This is an advance deposit receipt, not a tax invoice.</li>
                        <li>The balance is payable on or before delivery / collection.</li>
                      </>
                    )}
                  </ul>
                  {advance.notes && (
                    <p className="mt-1.5">
                      <span className="font-semibold">Notes:</span> {advance.notes}
                    </p>
                  )}
                </div>
              </div>
              <div className="p-3 flex flex-col justify-between min-h-[110px] border-t sm:border-t-0 border-zinc-400">
                <p className="text-right text-[10px] text-zinc-600">For {shop.shop_name.toUpperCase()}</p>
                <p className="text-right text-[10px] text-zinc-600 pt-10">Authorised Signatory</p>
              </div>
            </div>

            {/* Terms */}
            {terms.length > 0 && (
              <div className="p-3 border-t border-zinc-400">
                <p className="font-bold mb-1">Terms and Conditions:</p>
                <p className="mb-1 text-zinc-700">Thanks for doing business with us!</p>
                <ol className="list-decimal pl-4 space-y-0.5 text-zinc-700">
                  {terms.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ol>
              </div>
            )}
          </div>

          <div className="mt-1.5 flex justify-between gap-4 text-[9px] text-zinc-500">
            <span>Page 1 / 1 • This is a computer generated document.</span>
            <span className="font-semibold">{shop.shop_name}</span>
          </div>
        </div>
      )}
    </div>
  );
}
