"use client";

import React, { useEffect } from "react";
import { AlertTriangle, Package } from "lucide-react";
import { playBeep, readLowStockPrefs } from "@/lib/alertPrefs";

export type LowStockItem = {
  id: string;
  name: string;
  category?: string;
  stock: number;
  alertAt: number;
};

export default function LowStockAlarm({
  items,
  onClose,
}: {
  items: LowStockItem[];
  onClose: () => void;
}) {
  // Short beep on open, repeated every few seconds until the popup is closed
  // (if sound is on in Settings).
  useEffect(() => {
    if (!readLowStockPrefs().sound) return;
    playBeep();
    const timer = window.setInterval(playBeep, 2500);
    return () => window.clearInterval(timer);
  }, []);

  const sorted = [...items].sort((a, b) => a.stock - b.stock || a.name.localeCompare(b.name));

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        role="alertdialog"
        aria-labelledby="low-stock-title"
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden border-2 border-[#FCA5A5] flex flex-col max-h-[90vh]"
      >
        <div className="bg-gradient-to-r from-[#DC2626] to-[#F97316] px-6 py-5 flex items-center gap-3">
          <div className="w-11 h-11 rounded-full bg-white/20 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <h3 id="low-stock-title" className="text-lg font-black text-white leading-tight">
              Low Stock
            </h3>
            <p className="text-xs font-bold text-white/90">
              {items.length} {items.length === 1 ? "item needs" : "items need"} restocking
            </p>
          </div>
        </div>

        <div className="px-6 py-4 space-y-2.5 overflow-y-auto">
          {sorted.map((item) => {
            const isOut = item.stock <= 0;
            return (
              <div
                key={item.id}
                className="flex items-center gap-3 bg-[#FEF2F2]/60 border border-[#FECACA] rounded-2xl px-4 py-3"
              >
                <div className="w-10 h-10 rounded-xl bg-white border border-[#FECACA] flex items-center justify-center shrink-0">
                  <Package className="w-4 h-4 text-[#DC2626]" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-[#000000] leading-snug">{item.name}</p>
                  {item.category && (
                    <p className="text-xs text-[#000000]/50 font-semibold truncate">{item.category}</p>
                  )}
                </div>
                <div className="text-right shrink-0">
                  <span
                    className={`inline-block text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full ${
                      isOut ? "bg-[#DC2626] text-white" : "bg-[#FFEDD5] text-[#C2410C]"
                    }`}
                  >
                    {isOut ? "Out of stock" : `${item.stock} in stock`}
                  </span>
                  <p className="text-[10px] font-semibold text-[#000000]/45 mt-1">
                    Alert limit: {item.alertAt}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="px-6 py-4 border-t border-black/5 flex items-center justify-between gap-4">
          <p className="text-[11px] font-semibold text-[#000000]/45">
            Turn this popup or its sound off in Settings.
          </p>
          <button
            type="button"
            autoFocus
            onClick={onClose}
            className="bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-black px-6 py-3 rounded-2xl shadow-lg cursor-pointer transition-colors shrink-0"
          >
            OK
          </button>
        </div>
      </div>
    </div>
  );
}
