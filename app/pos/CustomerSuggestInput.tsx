"use client";

import React, { useId, useState } from "react";
import type { SavedCustomer } from "@/lib/types";

/**
 * A text input that lists saved customers matching what is typed. Picking one
 * hands the whole record back so the billing form can fill itself.
 */
export default function CustomerSuggestInput({
  field,
  customers,
  onOpen,
  onValue,
  onPick,
  ...inputProps
}: {
  field: "name" | "phone";
  customers: SavedCustomer[];
  /** Called when the box gains focus, to (re)load the customer list. */
  onOpen: () => void;
  onValue: (value: string) => void;
  onPick: (customer: SavedCustomer) => void;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & { value: string }) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const query = inputProps.value.trim().toLowerCase();
  const matches = query
    ? customers
        .filter((c) =>
          field === "phone" ? c.phone.includes(query) : c.name.toLowerCase().includes(query),
        )
        // Entries that start with the typed text come first.
        .sort((a, b) => Number(b[field].toLowerCase().startsWith(query)) - Number(a[field].toLowerCase().startsWith(query)))
        .slice(0, 6)
    : [];
  const show = open && matches.length > 0;

  const pick = (c: SavedCustomer) => {
    onPick(c);
    setOpen(false);
    setActive(-1);
  };

  return (
    <div className="relative">
      <input
        {...inputProps}
        autoComplete="off"
        role="combobox"
        aria-expanded={show}
        aria-controls={listId}
        onFocus={() => {
          setOpen(true);
          onOpen();
        }}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          onValue(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onKeyDown={(e) => {
          if (!show) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const step = e.key === "ArrowDown" ? 1 : -1;
            setActive((i) => (i + step + matches.length) % matches.length);
          } else if (e.key === "Enter" && active >= 0 && matches[active]) {
            e.preventDefault();
            pick(matches[active]);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      {show && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-30 left-0 min-w-full w-max max-w-[320px] mt-1 bg-white border border-black/10 rounded-lg shadow-lg max-h-56 overflow-y-auto"
        >
          {matches.map((c, i) => (
            <li key={c.phone} role="option" aria-selected={i === active}>
              <button
                type="button"
                // Keep focus on the input so the list is still there for the click.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(c)}
                className={`w-full text-left px-3 py-2 cursor-pointer hover:bg-[var(--accent-softer)] ${i === active ? "bg-[var(--accent-softer)]" : ""}`}
              >
                <span className="block text-xs font-bold text-black truncate">{c.name}</span>
                <span className="block text-[10px] font-semibold text-black/50 truncate">
                  {c.phone}
                  {c.business ? ` · ${c.business}` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
