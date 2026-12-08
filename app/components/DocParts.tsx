// Shared blocks of the boxed A4 tax invoice and advance receipt, so the two
// documents always put the shop, customer, bank and terms in the same places.
import React from "react";
import { formatPhone, shopLogoSrc } from "@/lib/shopProfile";
import type { BankDetails, ShopSettings } from "@/lib/types";

const DECLARATION =
  "Declaration: we declare that this invoice shows the actual price of the goods/services described and that all the particulars are true and correct.";

/** Top row of the box: centred title, copy marker on the right. */
export function DocTitle({ title }: { title: string }) {
  return (
    <div className="grid grid-cols-[1fr_auto_1fr] items-center px-2 py-1.5 border-b border-zinc-400">
      <span />
      <h1 className="text-[14px] font-extrabold tracking-[0.25em] uppercase text-[var(--accent)] whitespace-nowrap">
        {title}
      </h1>
      <span className="text-right text-[9px] font-semibold uppercase tracking-wider text-zinc-600">
        Original for Recipient
      </span>
    </div>
  );
}

/**
 * Left half: shop block, then customer block. Right half: a 2×2 grid of
 * document details with the space below it left blank.
 */
export function DocHeader({
  shop,
  meta,
  customer,
}: {
  shop: ShopSettings;
  meta: [string, string][];
  customer: {
    name?: string | null;
    phone?: string | null;
    address?: string | null;
    gstin?: string | null;
    business?: string | null;
  };
}) {
  const phone = formatPhone(shop.phone);
  const row = (label: string, value: React.ReactNode) =>
    value ? (
      <p>
        <span className="font-bold">{label}:</span> {value}
      </p>
    ) : null;
  const gstin = customer.gstin?.trim() || "";

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 border-b border-zinc-400">
      <div className="sm:border-r border-zinc-400">
        <div className="flex items-start gap-3 p-2.5 border-b border-zinc-400">
          <img src={shopLogoSrc(shop)} alt={shop.shop_name} className="w-24 h-24 shrink-0 object-contain" />
          <div className="min-w-0 break-words">
            <p className="text-[15px] font-extrabold uppercase tracking-tight">{shop.shop_name}</p>
            {row("GSTIN", shop.gstin && <span className="font-bold">{shop.gstin}</span>)}
            {row("Address", shop.address)}
            {row(
              "Mobile",
              phone &&
                phone.split(" / ").map((n, i) => (
                  <React.Fragment key={n}>
                    {i > 0 && " / "}
                    <span className="whitespace-nowrap">{n}</span>
                  </React.Fragment>
                )),
            )}
            {row("Email", shop.email)}
            {row("Website", shop.website)}
          </div>
        </div>
        <div className="p-2.5 break-words">
          <p className="font-bold">Customer Details:</p>
          <p className="font-bold">{customer.name?.trim() || "Counter Customer"}</p>
          {customer.business && <p className="font-bold uppercase">{customer.business}</p>}
          {gstin && <p className="font-bold">GSTIN: {gstin}</p>}
          {/* A GSTIN carries the PAN in characters 3–12. */}
          {gstin.length === 15 && <p className="font-bold">PAN: {gstin.slice(2, 12)}</p>}
          {customer.address && (
            <>
              <p className="font-bold">Billing Address:</p>
              <p className="whitespace-pre-line">{customer.address}</p>
            </>
          )}
          {row("Mobile", customer.phone ? `+91 ${customer.phone}` : "")}
        </div>
      </div>
      <div className="border-t sm:border-t-0 border-zinc-400">
        <div className="grid grid-cols-2">
          {meta.map(([label, value], i) => (
            <div
              key={label}
              className={`p-2.5 border-b border-zinc-400 ${i % 2 === 0 ? "border-r" : ""}`}
            >
              <p className="font-bold">{label}:</p>
              <p className="font-bold mt-1 break-words">{value}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Bank details beside the signatory box, then the bottom row: `aside` on the
 * left, terms and declaration on the right.
 */
export function DocFooter({
  shop,
  aside,
  declaration = true,
  customerBank,
}: {
  shop: ShopSettings;
  /** Saved on the bill when Settings asked for the buyer's bank. */
  customerBank?: BankDetails | null;
  aside?: React.ReactNode;
  declaration?: boolean;
}) {
  // A bill that saved the buyer's bank keeps showing it; otherwise the shop's
  // own bank prints only when Settings says so.
  const source = customerBank
    ? customerBank
    : shop.invoice_bank_source === "SHOP"
      ? { name: shop.bank_name, account: shop.bank_account, ifsc: shop.bank_ifsc, branch: shop.bank_branch }
      : null;
  const bank = (
    [
      ["Bank", source?.name],
      ["Account #", source?.account],
      ["IFSC Code", source?.ifsc],
      ["Branch", source?.branch],
    ] as const
  ).filter(([, v]) => v);
  const terms = (shop.invoice_terms || "")
    .split("\n")
    .map((s) => s.trim().replace(/^\d+[.)]\s*/, "")) // the list numbers itself
    .filter(Boolean);

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_300px] border-t border-zinc-400">
        <div className="p-2.5 sm:border-r border-zinc-400">
          {bank.length > 0 && (
            <>
              <p className="font-bold mb-1.5">{customerBank ? "Customer Bank Details:" : "Bank Details:"}</p>
              <div className="grid grid-cols-[68px_1fr] gap-x-2 gap-y-0.5">
                {bank.map(([label, value]) => (
                  <React.Fragment key={label}>
                    <span className="text-zinc-600">{label}:</span>
                    <span className="font-bold break-all">{value}</span>
                  </React.Fragment>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="p-2.5 flex flex-col justify-between min-h-[76px] border-t sm:border-t-0 border-zinc-400 text-right text-[10px] text-zinc-600">
          <p>For {shop.shop_name.toUpperCase()}</p>
          <p className="pt-8">Authorised Signatory</p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[1fr_300px] border-t border-zinc-400">
        <div className="p-2.5 sm:border-r border-zinc-400">{aside}</div>
        <div className="p-2.5 border-t sm:border-t-0 border-zinc-400 text-[10px] text-zinc-700">
          {terms.length > 0 && (
            <>
              <p className="font-bold text-zinc-900 mb-1">Terms and Conditions:</p>
              <p className="mb-1.5">Thanks for doing business with us!</p>
              <ol className="list-decimal pl-4 space-y-0.5">
                {terms.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ol>
            </>
          )}
          {declaration && <p className={terms.length > 0 ? "mt-2" : ""}>{DECLARATION}</p>}
        </div>
      </div>
    </>
  );
}

export function DocPageLine({ shopName }: { shopName: string }) {
  return (
    <div className="mt-1.5 flex justify-between gap-4 text-[9px] text-zinc-500">
      <span>Page 1 / 1 • This is a computer generated document and requires no signature.</span>
      <span className="font-semibold">{shopName}</span>
    </div>
  );
}
