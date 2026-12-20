import { dbStore } from "@/lib/dbStore";
import { getShopSettings, formatPhone } from "@/lib/shopSettings";
import { ArrowLeft, FileText } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AdvanceReceiptActions } from "./AdvanceReceiptActions";
import { advanceCharges } from "@/lib/advanceCharges";
import { numberToWords } from "@/lib/numberToWords";
import { placeOfSupply } from "@/lib/gst";
import { DocTitle, DocHeader, DocFooter, DocPageLine } from "@/app/components/DocParts";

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
  const shopPhone = formatPhone(shop.phone);

  if (!advance) {
    // A deposit renumbered to DEP-nn: send old links to its new number.
    const renumbered = await dbStore.renumberedInvoice(id);
    if (renumbered) {
      const query = new URLSearchParams(
        Object.entries(resolvedSearchParams).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])),
      ).toString();
      redirect(`/advance/${encodeURIComponent(renumbered)}${query ? "?" + query : ""}`);
    }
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
  const halfGstAmount = Math.round((charges.gstAmount / 2) * 100) / 100;
  const totalQty = advance.items.reduce((s, i) => s + (Number(i.quantity) || 0), 0);
  // GST advances carry the same tax columns as a tax invoice: share the bill
  // discount and GST across lines by value.
  const isGst = charges.gstAmount > 0;
  const taxableTotal = Math.max(0, charges.subtotal - charges.discountAmount);
  const lines = advance.items.map((item) => {
    const unit = Number(item.snapshot_price) || 0;
    const qty = Number(item.quantity) || 0;
    const gross = unit * qty;
    const share = charges.subtotal > 0 ? gross / charges.subtotal : 0;
    const taxable = taxableTotal * share;
    const tax = charges.gstAmount * share;
    return { item, unit, qty, taxable, tax, amount: isGst ? taxable + tax : gross };
  });
  const columns = isGst ? 8 : 5;
  const formattedTime = new Date(advance.created_at).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
  const dueLabel = isCompleted ? "Total Paid" : "Amount Payable";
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
                  ? "58mm 297mm"
                  : "80mm 297mm"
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
          .thermal-sheet {
            width: ${size === "58" ? "52mm" : "74mm"} !important;
            max-width: none !important;
            margin: 0 !important;
          }
        }
      `}</style>

      {/* Customers see only the receipt; the print window just triggers printing. */}
      {autoPrint && !isEmbed && (
        <div className="hidden">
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
        <div
          className="invoice-sheet thermal-sheet bg-white mx-auto text-black font-mono leading-tight p-3 print:p-0 box-content"
          style={{ width: size === "58" ? "52mm" : "74mm" }}
          data-page-width={size === "58" ? "58" : "80"}
        >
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
                <span>Due Date:</span>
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
                  <>
                    <div className="flex justify-between">
                      <span>CGST @ {halfGstRate}%:</span>
                      <span>{fmt(halfGstAmount)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>SGST @ {halfGstRate}%:</span>
                      <span>{fmt(charges.gstAmount - halfGstAmount)}</span>
                    </div>
                  </>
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
                  <span>AMOUNT PAYABLE:</span>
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
                <p>Balance payable on or before the due date.</p>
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
          <div className="a4-box border border-zinc-400 text-[11px] leading-snug">
            <DocTitle title={isCompleted ? "Advance Order Bill" : "Advance Receipt"} />
            <DocHeader
              shop={shop}
              meta={[
                ["Deposit #", advance.id],
                ["Order Date", `${formattedDate}, ${formattedTime}`],
                ["Place of Supply", placeOfSupply(shop.gstin)],
                ["Due Date", deliveryDate ?? "—"],
              ]}
              customer={{
                name: advance.customer_name,
                phone: advance.customer_phone,
                address: advance.customer_address,
                gstin: advance.customer_gstin,
                business: advance.customer_business,
              }}
            />

            {/* Items */}
            <div className="a4-items">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-[var(--accent-wash)] text-[10px] font-bold">
                  <th className="p-2 w-8 text-center border-b border-r border-zinc-400">#</th>
                  <th className="p-2 text-left border-b border-r border-zinc-400">Item</th>
                  {isGst && <th className="p-2 w-20 text-center border-b border-r border-zinc-400">HSN/SAC</th>}
                  <th className="p-2 w-24 text-right border-b border-r border-zinc-400">Rate / Item</th>
                  <th className="p-2 w-14 text-center border-b border-r border-zinc-400">Qty</th>
                  {isGst && (
                    <>
                      <th className="p-2 w-24 text-right border-b border-r border-zinc-400">Taxable Value</th>
                      <th className="p-2 w-24 text-right border-b border-r border-zinc-400">Tax Amount</th>
                    </>
                  )}
                  <th className="p-2 w-28 text-right border-b border-zinc-400">Amount</th>
                </tr>
              </thead>
              <tbody className="align-top">
                {lines.map(({ item, unit, qty, taxable, tax, amount }, index) => (
                  <tr key={index}>
                    <td className="p-2 text-center border-r border-zinc-300">{index + 1}</td>
                    <td className="p-2 border-r border-zinc-300">
                      <p className="font-bold uppercase">{item.snapshot_name}</p>
                      {item.snapshot_desc && <p className="text-[10px] text-zinc-500">{item.snapshot_desc}</p>}
                    </td>
                    {isGst && <td className="p-2 text-center font-mono border-r border-zinc-300">{shop.hsn_code || "—"}</td>}
                    <td className="p-2 text-right font-mono border-r border-zinc-300">{fmt(unit)}</td>
                    <td className="p-2 text-center border-r border-zinc-300">{qty}</td>
                    {isGst && (
                      <>
                        <td className="p-2 text-right font-mono border-r border-zinc-300">{fmt(taxable)}</td>
                        <td className="p-2 text-right font-mono border-r border-zinc-300">
                          {fmt(tax)}
                          <span className="block text-[9px] text-zinc-500">({charges.gstPercentage}%)</span>
                        </td>
                      </>
                    )}
                    <td className="p-2 text-right font-mono font-bold">{fmt(amount)}</td>
                  </tr>
                ))}
                {/* Filler keeps the column lines running down the page */}
                <tr aria-hidden="true" className="a4-filler">
                  {Array.from({ length: columns }).map((_, i, arr) => (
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
            <div className="border-t border-zinc-400">
              <div className="px-2.5 py-1 border-b border-zinc-300 text-zinc-600">
                Total Items / Qty : {advance.items.length} / {totalQty}
              </div>
              <div className="px-2.5 py-2 space-y-1 ml-auto w-full sm:w-[300px]">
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
                <div className={`flex justify-between items-baseline pt-1.5 mt-1 border-t border-zinc-400 ${isCompleted ? "" : "text-[var(--accent)]"}`}>
                  <span className="text-[17px] font-black">{dueLabel}</span>
                  <span className="font-mono text-[24px] font-black">₹{fmt(dueNum)}</span>
                </div>
              </div>
            </div>

            <div className="px-2.5 py-1.5 border-t border-zinc-400">
              <span className="text-zinc-600">{isCompleted ? "Total paid" : "Amount payable"} (in words): </span>
              <span className="font-semibold">INR {numberToWords(dueNum)}.</span>
            </div>
            <DocFooter
              shop={shop}
              customerBank={advance.customer_bank}
              declaration={false}
              aside={
                <>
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
                        <li>The balance is payable on or before the due date.</li>
                      </>
                    )}
                  </ul>
                  {advance.notes && (
                    <p className="mt-1.5">
                      <span className="font-semibold">Notes:</span> {advance.notes}
                    </p>
                  )}
                </>
              }
            />
          </div>

          <DocPageLine shopName={shop.shop_name} />
        </div>
      )}
    </div>
  );
}
