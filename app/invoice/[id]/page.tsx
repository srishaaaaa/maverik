import React from "react";
import { dbStore } from "@/lib/dbStore";
import { getShopSettings, formatPhone } from "@/lib/shopSettings";
import { ArrowLeft, FileText } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { InvoiceActions } from "./InvoiceActions";
import { numberToWords } from "@/lib/numberToWords";
import { placeOfSupply } from "@/lib/gst";
import { DocTitle, DocHeader, DocFooter, DocPageLine } from "@/app/components/DocParts";


export default async function InvoicePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const isEmbed = resolvedSearchParams.embed === "true";
  const isPrint = resolvedSearchParams.print === "true";
  const paper = resolvedSearchParams.paper || "a4";
  const size = resolvedSearchParams.size || "a4";

  const order = await dbStore.getOrderWithRelations(id);
  const shop = await getShopSettings();
  const shopPhone = formatPhone(shop.phone);

  if (!order) {
    // A bill renumbered to INV-n: send old links to its new number.
    const renumbered = await dbStore.renumberedInvoice(id);
    if (renumbered) {
      const query = new URLSearchParams(
        Object.entries(resolvedSearchParams).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])),
      ).toString();
      redirect(`/invoice/${encodeURIComponent(renumbered)}${query ? "?" + query : ""}`);
    }
    return (
      <div className="min-h-screen bg-zinc-50 flex flex-col items-center justify-center p-6 text-center font-sans text-zinc-800">
        <div className="w-12 h-12 rounded-lg border border-zinc-200 bg-white flex items-center justify-center mb-3 text-zinc-500 shadow-xs">
          <FileText className="w-6 h-6" />
        </div>
        <h1 className="text-base font-semibold text-zinc-900 mb-1">
          Invoice Not Found
        </h1>
        <p className="text-xs text-zinc-500 max-w-sm mb-5">
          The requested invoice identifier #{id} could not be found.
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

  const grandTotalNum = Number(order.grand_total) || 0;
  const subtotalNum = Number(order.subtotal) || 0;
  const discountNum = Number(order.discount_amount) || 0;
  const gstAmountNum = Number(order.gst_amount) || 0;
  const deliveryFeeNum = Number(order.delivery_fee) || 0;
  const cashReceivedNum = Number(order.cash_received) || 0;
  const splitCashNum = Number(order.split_cash) || 0;
  const splitGpayNum = Number(order.split_gpay) || 0;
  const splitCardNum = Number(order.split_card) || 0;
  const splitParts = (
    [
      ["Cash", splitCashNum],
      ["QR / GPay", splitGpayNum],
      ["Card", splitCardNum],
    ] as const
  ).filter(([, amt]) => amt > 0);
  const changeReturned =
    cashReceivedNum > grandTotalNum ? cashReceivedNum - grandTotalNum : 0;
  // Older advance balances collected along with this bill.
  const prevDues = order.prev_balance || [];
  const prevDuesNum = prevDues.reduce((sum, d) => sum + Number(d.amount), 0);
  const prevPaidNum = prevDues.filter((d) => d.paid !== false).reduce((sum, d) => sum + Number(d.amount), 0);
  const prevOwedNum = prevDuesNum - prevPaidNum;
  const receivedNum = cashReceivedNum + prevPaidNum;

  const creditOwed = order.payment_mode === "CREDIT";
  const creditDue = order.credit_due_date
    ? new Date(order.credit_due_date).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })
    : "";

  const paymentLabel = creditOwed
    ? "Credit (Unpaid)"
    : order.payment_mode === "SPLIT"
      ? `Split · ${splitParts.map(([label]) => label).join(" + ")}`
      : order.payment_mode === "GPAY"
        ? "QR / GPay"
        : order.payment_mode === "CARD"
          ? "Card"
          : "Cash";

  // Bills saved before GST became exclusive have GST embedded in the subtotal
  // (grand total = subtotal - discount + delivery). Newer bills add it on top.
  const gstInclusive =
    order.is_gst &&
    gstAmountNum > 0 &&
    Math.abs(subtotalNum - discountNum + deliveryFeeNum - grandTotalNum) < 0.01;
  const gstPriceNote = gstInclusive ? "incl. GST" : "excl. GST";

  // Offer lines: original catalogue price vs. the offer price that was billed.
  // Older lines did not store the original price, so it is derived from the %.
  const offerFor = (item: (typeof order.items)[number]) => {
    const pct = Number(item.offer_pct) || 0;
    if (pct <= 0) return null;
    const price = Number(item.snapshot_price) || 0;
    const original =
      item.original_price !== null && item.original_price !== undefined
        ? Number(item.original_price)
        : pct < 100
          ? Math.round((price / (1 - pct / 100)) * 100) / 100
          : price;
    if (original <= price) return null;
    return { pct, original, price, save: original - price };
  };
  const offerSavingsNum = order.items.reduce((sum, item) => {
    const offer = offerFor(item);
    return offer ? sum + offer.save * Number(item.quantity) : sum;
  }, 0);
  const inr = (n: number) =>
    n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const halfGstRate = order.gst_percentage ? order.gst_percentage / 2 : 9;
  // Rounded to the paisa; SGST takes the remainder so the two add up exactly.
  const halfGstAmount = gstAmountNum > 0 ? Math.round((gstAmountNum / 2) * 100) / 100 : 0;

  // A4 table: share bill discount and GST across lines by value, so the
  // Taxable Value and Tax Amount columns add up to the totals below.
  const afterDiscountNum = Math.max(0, subtotalNum - discountNum);
  const taxableTotalNum = order.is_gst
    ? gstInclusive
      ? afterDiscountNum - gstAmountNum
      : afterDiscountNum
    : afterDiscountNum;
  const lines = order.items.map((item) => {
    const unit = Number(item.snapshot_price) || 0;
    const qty = Number(item.quantity) || 0;
    const gross = unit * qty;
    const share = subtotalNum > 0 ? gross / subtotalNum : 0;
    const tax = order.is_gst ? gstAmountNum * share : 0;
    const taxable = afterDiscountNum * share - (gstInclusive ? tax : 0);
    return { item, unit, qty, gross, taxable, tax, amount: order.is_gst ? taxable + tax : gross };
  });
  const totalQty = lines.reduce((s, l) => s + l.qty, 0);
  const showHsn = order.is_gst; // GST invoices always carry the HSN/SAC column
  const formattedDate = new Date(order.bill_date).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });

  const formattedTime = new Date(order.created_at).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });

  return (
    <div
      className={`min-h-screen bg-zinc-100/70 text-zinc-900 font-sans ${
        isEmbed ? "p-2 sm:p-4" : "py-8 px-3 sm:px-6"
      } flex flex-col items-center print:bg-white print:p-0 print:m-0`}
    >
      {/* Print Stylesheet */}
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
          .print-hidden {
            display: none !important;
          }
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

      {/* The customer's link shows only the bill. The print window still needs this
          to open the print dialog, but nothing of it is shown. */}
      {isPrint && !isEmbed && (
        <div className="hidden">
          <InvoiceActions
            orderId={order.id}
            customerName={order.customer_name}
            customerPhone={order.customer_phone}
            grandTotal={grandTotalNum}
            isGst={order.is_gst}
            autoPrint={isPrint}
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
            {order.is_gst && <p className="text-[11px] font-bold mt-1">GSTIN: {shop.gstin || "—"}</p>}
          </div>
          <div className="text-[11px] pb-3 border-b border-dashed border-black/40 mb-3 space-y-1">
            <div className="flex justify-between">
              <span className="font-bold">{order.is_gst ? "TAX INVOICE" : "INVOICE"}</span>
              <span className="text-right break-all">#{order.id}</span>
            </div>
            <div className="flex justify-between">
              <span>Date:</span>
              <span>{formattedDate} {formattedTime}</span>
            </div>
            <div className="flex justify-between">
              <span>Customer:</span>
              <span className="font-semibold text-right">{order.customer_name || "Counter Sale"}</span>
            </div>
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
                {order.items.map((item, i) => (
                  <tr key={i} className="border-b border-dashed border-black/15">
                    <td className="py-1.5 pr-1">
                      <div className="font-semibold">{item.snapshot_name}</div>
                      {order.is_gst && shop.hsn_code && (
                        <div className="text-[9px]">HSN/SAC: {shop.hsn_code}</div>
                      )}
                      {(() => {
                        const offer = offerFor(item);
                        return offer ? (
                          <div className="text-[9px] font-semibold">
                            Offer: <span className="line-through">₹{inr(offer.original)}</span> → ₹{inr(offer.price)}
                            <span className="block">You save ₹{inr(offer.save)} ({offer.pct}% off)</span>
                          </div>
                        ) : null;
                      })()}
                    </td>
                    <td className="py-1.5 text-center">{item.quantity}</td>
                    <td className="py-1.5 text-right font-medium">{(item.quantity * Number(item.snapshot_price)).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="text-[11px] py-3 border-b border-dashed border-black/40 mb-3 space-y-1.5">
            <div className="flex justify-between">
              <span>Subtotal:</span>
              <span>{subtotalNum.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
            </div>
            {offerSavingsNum > 0 && (
              <div className="flex justify-between">
                <span>Offer savings (in rates):</span>
                <span>{inr(offerSavingsNum)}</span>
              </div>
            )}
            {discountNum > 0 && (
              <div className="flex justify-between text-black">
                <span>Discount:</span>
                <span>-{discountNum.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
              </div>
            )}
            {order.is_gst && gstAmountNum > 0 && (
              <>
                <div className="flex justify-between">
                  <span>CGST @ {halfGstRate}%:</span>
                  <span>{inr(halfGstAmount)}</span>
                </div>
                <div className="flex justify-between">
                  <span>SGST @ {halfGstRate}%:</span>
                  <span>{inr(gstAmountNum - halfGstAmount)}</span>
                </div>
              </>
            )}
            {deliveryFeeNum > 0 && (
              <div className="flex justify-between">
                <span>Delivery:</span>
                <span>{deliveryFeeNum.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
              </div>
            )}
            <div className={`flex justify-between mt-2 pt-1 border-t border-dashed border-black/40 ${prevDuesNum > 0 ? "font-bold" : "text-[16px] font-black"}`}>
              <span>{prevDuesNum > 0 ? "TOTAL:" : "AMOUNT PAYABLE:"}</span>
              <span>₹{grandTotalNum.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
            </div>
            {prevDues.map((d) => (
              <div key={d.advanceId} className="flex justify-between">
                <span>Prev. balance ({d.advanceId}){d.paid === false ? " DUE" : " PAID"}:</span>
                <span>{inr(Number(d.amount))}</span>
              </div>
            ))}
            {prevDuesNum > 0 && (
              <div className="flex justify-between text-[16px] font-black">
                <span>AMOUNT PAYABLE:</span>
                <span>₹{inr(grandTotalNum + prevDuesNum)}</span>
              </div>
            )}
            {prevOwedNum > 0 && (
              <div className="flex justify-between font-black">
                <span>BALANCE DUE:</span>
                <span>₹{inr(prevOwedNum)}</span>
              </div>
            )}
          </div>
          <div className="text-[10px] space-y-1 mb-3">
            <p className="font-semibold text-center">{paymentLabel}</p>
            {creditOwed && (
              <div className="flex justify-between font-bold">
                <span>Balance due by {creditDue}:</span>
                <span>{inr(grandTotalNum)}</span>
              </div>
            )}
            {order.payment_mode === "SPLIT" &&
              splitParts.map(([label, amt]) => (
                <div key={label} className="flex justify-between">
                  <span>{label}:</span>
                  <span>{inr(amt)}</span>
                </div>
              ))}
            {order.payment_mode === "CASH" && cashReceivedNum > 0 && (
              <div className="flex justify-between">
                <span>Cash received:</span>
                <span>{inr(receivedNum)}</span>
              </div>
            )}
            {changeReturned > 0 && (
              <div className="flex justify-between">
                <span>Change returned:</span>
                <span>{inr(changeReturned)}</span>
              </div>
            )}
            <div className="border-b border-dashed border-black/20 pb-2 mb-2" />
            <p className="text-[9px] uppercase tracking-wider text-center text-gray-700">{numberToWords(grandTotalNum + prevDuesNum)}</p>
          </div>
          <div className="text-[11px] text-center pt-2 font-semibold italic">
            Thank you for your business!
          </div>
        </div>
      ) : (
        <div className="invoice-sheet a4-sheet w-full max-w-[794px] bg-white border border-zinc-200/80 shadow-xs rounded-sm p-5 sm:p-8 text-zinc-900 print:border-none print:shadow-none print:p-0 print:rounded-none">
          <div className="a4-box border border-zinc-400 text-[11px] leading-snug">
            <DocTitle title={order.is_gst ? "Tax Invoice" : "Invoice"} />
            <DocHeader
              shop={shop}
              meta={[
                ["Invoice #", order.id],
                ["Invoice Date", formattedDate],
                ["Place of Supply", placeOfSupply(shop.gstin)],
                ["Due Date", creditDue || formattedDate],
              ]}
              customer={{
                name: order.customer_name,
                phone: order.customer_phone,
                address: order.customer_address,
                gstin: order.customer_gstin,
                business: order.customer_business,
              }}
            />

            {/* Items */}
            <div className="a4-items">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-[var(--accent-wash)] text-[10px] font-bold">
                  <th className="p-2 w-8 text-center border-b border-r border-zinc-400">#</th>
                  <th className="p-2 text-left border-b border-r border-zinc-400">Item</th>
                  {showHsn && <th className="p-2 w-20 text-center border-b border-r border-zinc-400">HSN/SAC</th>}
                  <th className="p-2 w-24 text-right border-b border-r border-zinc-400">Rate / Item</th>
                  <th className="p-2 w-14 text-center border-b border-r border-zinc-400">Qty</th>
                  {order.is_gst && (
                    <>
                      <th className="p-2 w-24 text-right border-b border-r border-zinc-400">Taxable Value</th>
                      <th className="p-2 w-24 text-right border-b border-r border-zinc-400">Tax Amount</th>
                    </>
                  )}
                  <th className="p-2 w-28 text-right border-b border-zinc-400">Amount</th>
                </tr>
              </thead>
              <tbody className="align-top">
                {lines.map(({ item, unit, qty, taxable, tax, amount }, index) => {
                  const offer = offerFor(item);
                  return (
                    <tr key={index}>
                      <td className="p-2 text-center border-r border-zinc-300">{index + 1}</td>
                      <td className="p-2 border-r border-zinc-300">
                        <p className="font-bold uppercase">{item.snapshot_name}</p>
                        {offer && (
                          <p className="text-[9px] font-semibold text-[#15803D]">
                            Offer {offer.pct}% off · was <span className="line-through">₹{inr(offer.original)}</span>
                          </p>
                        )}
                      </td>
                      {showHsn && <td className="p-2 text-center font-mono border-r border-zinc-300">{shop.hsn_code || "—"}</td>}
                      <td className="p-2 text-right font-mono border-r border-zinc-300">{inr(unit)}</td>
                      <td className="p-2 text-center border-r border-zinc-300">{qty}</td>
                      {order.is_gst && (
                        <>
                          <td className="p-2 text-right font-mono border-r border-zinc-300">{inr(taxable)}</td>
                          <td className="p-2 text-right font-mono border-r border-zinc-300">
                            {inr(tax)}
                            <span className="block text-[9px] text-zinc-500">({Number(order.gst_percentage) || 0}%)</span>
                          </td>
                        </>
                      )}
                      <td className="p-2 text-right font-mono font-bold">{inr(amount)}</td>
                    </tr>
                  );
                })}
                {/* Filler keeps the column lines running down the page */}
                <tr aria-hidden="true" className="a4-filler">
                  {Array.from({ length: 5 + (showHsn ? 1 : 0) + (order.is_gst ? 2 : 0) }).map((_, i, arr) => (
                    <td
                      key={i}
                      style={{ height: `${Math.max(40, 220 - lines.length * 36)}px` }}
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
                Total Items / Qty : {lines.length} / {totalQty}
                {offerSavingsNum + discountNum > 0 && (
                  <p className="mt-1 font-bold text-[#15803D]">You saved ₹{inr(offerSavingsNum + discountNum)} on this bill</p>
                )}
              </div>
              <div className="px-2.5 py-2 space-y-1 ml-auto w-full sm:w-[300px]">
                {(discountNum > 0 || !order.is_gst) && (
                  <div className="flex justify-between">
                    <span>Sub Total</span>
                    <span className="font-mono">₹{inr(subtotalNum)}</span>
                  </div>
                )}
                {discountNum > 0 && (
                  <div className="flex justify-between">
                    <span>Discount{order.discount_type === "PERCENT" ? ` (${order.discount_value}%)` : ""}</span>
                    <span className="font-mono">− ₹{inr(discountNum)}</span>
                  </div>
                )}
                {order.is_gst && (
                  <>
                    <div className="flex justify-between font-bold">
                      <span>Taxable Amount</span>
                      <span className="font-mono">₹{inr(taxableTotalNum)}</span>
                    </div>
                    {gstAmountNum > 0 && (
                      <>
                        <div className="flex justify-between">
                          <span>CGST {halfGstRate}%</span>
                          <span className="font-mono">₹{inr(halfGstAmount)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>SGST {halfGstRate}%</span>
                          <span className="font-mono">₹{inr(gstAmountNum - halfGstAmount)}</span>
                        </div>
                      </>
                    )}
                  </>
                )}
                {deliveryFeeNum > 0 && (
                  <div className="flex justify-between">
                    <span>Delivery Charges</span>
                    <span className="font-mono">₹{inr(deliveryFeeNum)}</span>
                  </div>
                )}
                <div className="flex justify-between items-baseline pt-1.5 mt-1 border-t border-zinc-400">
                  <span className="text-[13px] font-bold">Total</span>
                  <span className="font-mono text-[14px] font-bold">₹{inr(grandTotalNum)}</span>
                </div>
                {prevDues.map((d) => (
                  <div key={d.advanceId} className="flex justify-between gap-2">
                    <span>Previous Balance ({d.advanceId}){d.paid === false ? " – Due" : " – Paid"}</span>
                    <span className="font-mono">₹{inr(Number(d.amount))}</span>
                  </div>
                ))}
                <div className="flex justify-between items-baseline pt-1.5 mt-1 border-t border-zinc-400 text-[var(--accent)]">
                  <span className="text-[17px] font-black">Amount Payable</span>
                  <span className="font-mono text-[24px] font-black">₹{inr(grandTotalNum + prevDuesNum)}</span>
                </div>
                {creditOwed && (
                  <div className="flex justify-between font-bold">
                    <span>On Credit, Due {creditDue}:</span>
                    <span className="font-mono">₹{inr(grandTotalNum)}</span>
                  </div>
                )}
                {prevOwedNum > 0 && (
                  <div className="flex justify-between font-bold">
                    <span>Balance Due:</span>
                    <span className="font-mono">₹{inr(prevOwedNum)}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="px-2.5 py-1.5 border-t border-zinc-400">
              <span className="text-zinc-600">Amount payable (in words): </span>
              <span className="font-semibold">INR {numberToWords(grandTotalNum + prevDuesNum)}.</span>
            </div>
            <DocFooter
              shop={shop}
              customerBank={order.customer_bank}
              aside={
                <>
                  <p className="font-bold mb-1">Payment Details:</p>
                  <div className="grid grid-cols-[68px_1fr] gap-x-2 gap-y-0.5">
                    <span className="text-zinc-600">Mode:</span>
                    <span className="font-semibold">{paymentLabel}</span>
                    {order.payment_mode === "SPLIT" &&
                      splitParts.map(([label, amt]) => (
                        <React.Fragment key={label}>
                          <span className="text-zinc-600">{label}:</span>
                          <span className="font-semibold font-mono">₹{inr(amt)}</span>
                        </React.Fragment>
                      ))}
                    {receivedNum > 0 && (
                      <>
                        <span className="text-zinc-600">Received:</span>
                        <span className="font-semibold font-mono">₹{inr(receivedNum)}</span>
                      </>
                    )}
                    {changeReturned > 0 && (
                      <>
                        <span className="text-zinc-600">Change:</span>
                        <span className="font-semibold font-mono">₹{inr(changeReturned)}</span>
                      </>
                    )}
                  </div>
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
