"use client";

import { useEffect } from "react";

export function useThermalPageSize() {
  // Thermal receipts: size the printed page to the receipt's own height,
  // so the PDF / roll printer gets one page with no blank tail.
  useEffect(() => {
    const fitPage = () => {
      const sheet = document.querySelector<HTMLElement>(".thermal-sheet");
      if (!sheet) return;
      const pageWidth = sheet.dataset.pageWidth || "80";
      const pxPerMm = 96 / 25.4;
      const heightMm = Math.ceil(sheet.scrollHeight / pxPerMm) + 10; // + top/bottom margin
      let style = document.getElementById("thermal-page-size");
      if (!style) {
        style = document.createElement("style");
        style.id = "thermal-page-size";
        // After the page's own @page rule, so this one wins.
        document.body.appendChild(style);
      }
      style.textContent = `@media print { @page { size: ${pageWidth}mm ${heightMm}mm; } }`;
    };
    fitPage();
    window.addEventListener("beforeprint", fitPage);
    return () => window.removeEventListener("beforeprint", fitPage);
  }, []);
}
