"use client";

import React, { useState } from "react";
import {
  Settings2,
  Store,
  User,
  Phone,
  Mail,
  MapPin,
  Clock,
  Camera,
  Printer,
  Hash,
  RotateCcw,
  Globe,
  Landmark,
  Percent,
  ImageIcon,
  Upload,
  Trash2,
  Save,
  Loader2,
  Check,
  AlertCircle,
  Palette,
  Lock,
  KeyRound,
  Eye,
  EyeOff,
  Users,
  FileText,
} from "lucide-react";
import type { ShopSettings } from "@/lib/types";
import { GSTIN_RE, HSN_RE, normalizeGstin, normalizeHsn } from "@/lib/gst";
import {
  updateShopSettings,
  changePasscode,
  changeStaffPasscode,
  fetchStaffAccess,
  createStaffMember,
  deleteStaffMember,
  saveStaffAccess,
} from "@/app/pos/actions";
import { POS_PANELS, sanitizePanels, type PosPanel } from "@/lib/posAccess";
import type { StaffAccessRow } from "@/lib/passcodes";

type PasscodeRole = "admin" | "staff";

import {
  ACCENT_PRESETS,
  DEFAULT_ACCENT,
  accentCssVars,
  isLightColor,
  normalizeHex,
} from "@/lib/shopProfile";

const MAX_LOGO_EDGE = 512;

interface SettingsPanelProps {
  shop: ShopSettings;
  onSaved: (settings: ShopSettings) => void;
}

const inputCls =
  "w-full bg-white border border-[#000000]/15 rounded-lg px-3 py-2.5 text-sm font-semibold text-[#000000] placeholder:text-[#000000]/30 focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20 transition-colors";

const labelCls =
  "block text-[10px] font-extrabold uppercase tracking-widest text-[#000000]/50 mb-1.5";

/** Downscale + re-encode an uploaded image so the stored data URL stays small. */
const fileToDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the selected file."));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("That file is not a valid image."));
      image.onload = () => {
        const scale = Math.min(1, MAX_LOGO_EDGE / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(image.width * scale);
        canvas.height = Math.round(image.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Image processing is not supported here."));
          return;
        }
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/png"));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });

/* ── Labelled field helpers ──────────────────────────────────────── */

function TextField({
  id,
  label,
  value,
  onChange,
  placeholder,
  icon,
  className = "",
  mono = false,
  inputMode,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  icon?: React.ReactNode;
  className?: string;
  mono?: boolean;
  inputMode?: "text" | "tel" | "email" | "url" | "numeric";
}) {
  return (
    <div className={className}>
      <label className={labelCls} htmlFor={id}>
        {label}
      </label>
      <div className="relative">
        {icon && (
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#000000]/30 pointer-events-none">
            {icon}
          </span>
        )}
        <input
          id={id}
          value={value}
          inputMode={inputMode}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={`${inputCls} ${icon ? "pl-9" : ""} ${mono ? "font-mono placeholder:font-sans" : ""}`}
        />
      </div>
    </div>
  );
}

function TextAreaField({
  id,
  label,
  value,
  onChange,
  placeholder,
  icon,
  className = "",
  rows = 2,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  icon?: React.ReactNode;
  className?: string;
  rows?: number;
}) {
  return (
    <div className={className}>
      <label className={labelCls} htmlFor={id}>
        {label}
      </label>
      <div className="relative">
        {icon && (
          <span className="absolute left-3 top-3 text-[#000000]/30 pointer-events-none">
            {icon}
          </span>
        )}
        <textarea
          id={id}
          rows={rows}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={`${inputCls} ${icon ? "pl-9" : ""} block resize-none ${rows === 1 ? "[field-sizing:content]" : ""}`}
        />
      </div>
    </div>
  );
}

/* ── Accent colour picker ───────────────────────────────────────── */

/**
 * Picks the single accent colour used across the entire app. Selecting a swatch
 * applies the derived CSS variables to <html> immediately (live preview) so the
 * admin sees the whole POS — and any open invoice tab — repaint before saving.
 */
function ThemePicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (hex: string) => void;
}) {
  const current = normalizeHex(value) || DEFAULT_ACCENT;
  const [custom, setCustom] = React.useState(current);

  // Keep the hex box in sync when a preset is chosen.
  React.useEffect(() => {
    setCustom(current);
  }, [current]);

  const previewVars = accentCssVars(current) as React.CSSProperties;

  const commitCustom = (raw: string) => {
    setCustom(raw);
    const normalized = normalizeHex(raw);
    if (normalized) onChange(normalized);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-center">
      <div>
      <div className="flex flex-wrap gap-2 mb-3">
        {ACCENT_PRESETS.map((preset) => {
          const active = normalizeHex(preset) === current;
          return (
            <button
              key={preset}
              type="button"
              title={preset}
              aria-label={`Use accent ${preset}`}
              aria-pressed={active}
              onClick={() => onChange(preset)}
              style={{ backgroundColor: preset }}
              className={`w-7 h-7 rounded-md transition-transform cursor-pointer ${
                active
                  ? "ring-2 ring-offset-2 ring-[var(--accent)] scale-110"
                  : "hover:scale-110"
              }`}
            />
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label
          className="relative w-11 h-9 rounded-lg overflow-hidden border border-[#000000]/15 cursor-pointer shrink-0"
          style={{ backgroundColor: current }}
          title="Pick a custom colour"
        >
          <input
            type="color"
            value={current}
            onChange={(e) => onChange(e.target.value.toUpperCase())}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            aria-label="Custom accent colour"
          />
        </label>
        <input
          value={custom}
          onChange={(e) => commitCustom(e.target.value)}
          placeholder="#EC1F24"
          spellCheck={false}
          className="w-32 bg-white border border-[#000000]/15 rounded-lg px-3 py-2 text-sm font-mono font-semibold text-[#000000] focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20 transition-colors"
        />
        <button
          type="button"
          onClick={() => onChange(DEFAULT_ACCENT)}
          className="text-[10px] font-extrabold uppercase tracking-wider text-[#000000]/50 hover:text-[var(--accent)] underline underline-offset-2 cursor-pointer transition-colors"
        >
          Reset
        </button>
      </div>

      </div>

      {/* Live preview card */}
      <div
        style={previewVars}
        className="rounded-xl overflow-hidden border border-[#000000]/10"
      >
        <div className="p-4 text-center" style={{ backgroundColor: current, color: isLightColor(current) ? "#1C1917" : "#FFFFFF" }}>
          <p className="text-sm font-black uppercase tracking-tight">Card Preview</p>
          <p className="text-[10px] font-semibold opacity-80 mt-0.5">
            Buttons, links, totals and invoice headers use this colour.
          </p>
        </div>
        <div className="bg-white p-3 flex items-center gap-2">
          <span
            className="px-3 py-1.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider"
            style={{ backgroundColor: current, color: isLightColor(current) ? "#1C1917" : "#FFFFFF" }}
          >
            Button
          </span>
          <span className="text-[10px] font-bold" style={{ color: current }}>
            Accent link
          </span>
          <span
            className="ml-auto text-[10px] font-extrabold px-2.5 py-1 rounded-md"
            style={{ backgroundColor: `color-mix(in srgb, ${current} 14%, #FFFFFF)`, color: current }}
          >
            Total ₹1,250
          </span>
        </div>
      </div>
    </div>
  );
}

export default function SettingsPanel({
  shop,
  onSaved,
}: SettingsPanelProps) {
  const [form, setForm] = useState<ShopSettings>(shop);
  const [gstDraft, setGstDraft] = useState(String(shop.default_gst_pct));
  const [status, setStatus] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const logoInputRef = React.useRef<HTMLInputElement | null>(null);

  const setField = <K extends keyof ShopSettings>(key: K, value: ShopSettings[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setStatus(null);
  };

  /**
   * Live theme preview: write the derived accent variables onto <html> the moment
   * a colour is picked, so the admin sees the entire POS repaint instantly. The
   * persisted value only changes on Save.
   */
  // Leaving Settings repaints with the saved colour (updated by onSaved). The
  // server-injected vars live on the same inline style, so removing them would
  // drop the page back to the globals.css fallback until the next reload.
  const savedAccentRef = React.useRef(shop.accent_color);
  React.useEffect(() => {
    savedAccentRef.current = shop.accent_color;
  }, [shop.accent_color]);

  React.useEffect(() => {
    const root = document.documentElement;
    const apply = (accent: string) =>
      Object.entries(accentCssVars(accent)).forEach(([key, value]) =>
        root.style.setProperty(key, value),
      );
    apply(form.accent_color);
    return () => apply(savedAccentRef.current);
  }, [form.accent_color]);

  const handleLogoPick = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setStatus({ tone: "err", text: "Please choose an image file (PNG or JPG)." });
      return;
    }
    try {
      const dataUrl = await fileToDataUrl(file);
      setField("logo_data_url", dataUrl);
      setStatus({ tone: "ok", text: "Logo updated — remember to save your changes." });
    } catch (err) {
      setStatus({ tone: "err", text: (err as Error).message });
    }
  };

  const handleSave = async () => {
    if (isSaving) return;
    if (!form.shop_name.trim()) {
      setStatus({ tone: "err", text: "Shop name is required." });
      return;
    }
    const gstin = normalizeGstin(form.gstin);
    if (gstin && !GSTIN_RE.test(gstin)) {
      setStatus({ tone: "err", text: "GSTIN must be 15 characters, e.g. 33ABCDE1234F1Z5." });
      return;
    }
    const hsn = normalizeHsn(form.hsn_code);
    if (hsn && !HSN_RE.test(hsn)) {
      setStatus({ tone: "err", text: "HSN / SAC must be 4, 6 or 8 digits." });
      return;
    }
    const gstPct = Number(gstDraft);
    if (!gstDraft.trim() || !(gstPct > 0 && gstPct <= 100)) {
      setStatus({ tone: "err", text: "Default GST % must be between 0 and 100." });
      return;
    }
    setIsSaving(true);
    setStatus(null);
    try {
      const saved = await updateShopSettings({ ...form, gstin, hsn_code: hsn, default_gst_pct: gstPct });
      setForm(saved);
      setGstDraft(String(saved.default_gst_pct));
      onSaved(saved);
      setStatus({ tone: "ok", text: "Shop details saved." });
    } catch (err) {
      console.error("Failed to save shop settings:", err);
      setStatus({ tone: "err", text: "Could not save settings. Please try again." });
    } finally {
      setIsSaving(false);
    }
  };

  const logoPreview = form.logo_data_url || "/logo.png";

  const resetForm = () => {
    setForm(shop);
    setGstDraft(String(shop.default_gst_pct));
    setStatus(null);
  };

  return (
    <div className="flex-1 flex flex-col max-w-[1400px] mx-auto w-full pb-8 pr-2 animate-in fade-in duration-300 gap-6">
      {/* Header: title on the left, Reset / Save on the right */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <h2 className="text-[28px] font-black text-[#000000] tracking-tight leading-tight">Shop Settings</h2>
          <p className="text-sm font-medium text-[#000000]/60 mt-1">
            Shop profile used across invoices, receipts and the app header.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:justify-end">
          {status && (
            <span
              className={`inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider ${
                status.tone === "ok" ? "text-[#15803D]" : "text-[#B91C1C]"
              }`}
            >
              {status.tone === "ok" ? <Check className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
              {status.text}
            </span>
          )}
          <button
            type="button"
            onClick={resetForm}
            className="inline-flex items-center gap-2 border-2 border-[var(--accent)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-on)] text-xs font-black uppercase tracking-wider px-5 py-2.5 rounded-xl cursor-pointer transition-colors"
          >
            <RotateCcw className="w-4 h-4" /> Reset
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            className="inline-flex items-center gap-2 bg-[var(--accent)] hover:bg-[var(--accent-strong)] disabled:opacity-50 text-[var(--accent-on)] text-xs font-black uppercase tracking-wider px-5 py-2.5 rounded-xl cursor-pointer transition-colors"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {isSaving ? "Saving..." : "Save Settings"}
          </button>
        </div>
      </div>

      {/* Two independent columns of cards: each column stacks with one even gap, so nothing leaves holes. */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
        <div className="flex flex-col gap-6 min-w-0">
          <SettingsCard icon={<Store className="w-5 h-5" />} title="Shop Profile" subtitle="Logo, owner and business title">
            <div className="flex items-center gap-4 rounded-2xl bg-[#000000]/[0.03] border border-[#000000]/5 p-4">
              <img src={logoPreview} alt="Shop logo preview" className="w-20 h-20 object-contain shrink-0 rounded-xl" />
              <div className="min-w-0">
                <p className="text-sm font-black text-[#000000]">Company Logo</p>
                <p className="text-xs font-medium text-[#000000]/60 mb-2">
                  Shown on invoices, receipts and the app. Square PNG works best.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 bg-[var(--accent)] hover:bg-[var(--accent-strong)] text-[var(--accent-on)] text-xs font-black px-4 py-2 rounded-full cursor-pointer transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" /> Upload logo
                  </button>
                  {form.logo_data_url && (
                    <button
                      type="button"
                      onClick={() => setField("logo_data_url", null)}
                      className="inline-flex items-center gap-1.5 bg-[#000000]/5 hover:bg-[#000000]/10 text-[#000000] text-xs font-black px-4 py-2 rounded-full cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Reset logo
                    </button>
                  )}
                </div>
                <input ref={logoInputRef} type="file" accept="image/*" onChange={handleLogoPick} className="hidden" />
              </div>
            </div>
            <TextField id="set-owner" label="Shop Owner Name" icon={<User className="w-3.5 h-3.5" />} value={form.owner_name} placeholder="Gayathri" onChange={(v) => setField("owner_name", v)} />
            <TextField id="set-shop" label="Shop Name" icon={<Store className="w-3.5 h-3.5" />} value={form.shop_name} placeholder="MAAVIKS DTF" onChange={(v) => setField("shop_name", v)} />
            <TextField id="set-tagline" label="Tagline / Sub-heading" icon={<FileText className="w-3.5 h-3.5" />} value={form.tagline} placeholder="A short line under your shop name" onChange={(v) => setField("tagline", v)} />
            <TextAreaField id="set-services" rows={1} label="Catalogue Headline / Services" icon={<Printer className="w-3.5 h-3.5" />} value={form.services} placeholder="What you sell, separated by •" onChange={(v) => setField("services", v)} />
          </SettingsCard>

          <SettingsCard icon={<Percent className="w-5 h-5" />} title="Tax & Invoice Numbers" subtitle="Shown on GST invoices">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <TextField id="set-gstin" label="GSTIN" icon={<Hash className="w-3.5 h-3.5" />} value={form.gstin} placeholder="Optional" mono onChange={(v) => setField("gstin", v)} />
              <TextField id="set-hsn" label="HSN / SAC Code" icon={<Hash className="w-3.5 h-3.5" />} value={form.hsn_code} placeholder="Optional" mono onChange={(v) => setField("hsn_code", v)} />
              <TextField
                id="set-default-gst"
                label="Default GST %"
                icon={<Percent className="w-3.5 h-3.5" />}
                value={gstDraft}
                placeholder="18"
                mono
                inputMode="numeric"
                onChange={(v) => {
                  setGstDraft(v.replace(/[^0-9.]/g, ""));
                  setStatus(null);
                }}
              />
              <TextField
                id="set-invoice-start"
                label="Invoice No. Starts At"
                icon={<Hash className="w-3.5 h-3.5" />}
                value={form.invoice_start_no ? String(form.invoice_start_no) : ""}
                placeholder="1"
                mono
                inputMode="numeric"
                onChange={(v) => setField("invoice_start_no", Number(v.replace(/\D/g, "").slice(0, 9)))}
              />
            </div>
          </SettingsCard>

          <SettingsCard icon={<Landmark className="w-5 h-5" />} title="Bank Details" subtitle="Printed on A4 invoices. Leave blank to hide">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <TextField id="set-bank-name" label="Bank Name" icon={<Landmark className="w-3.5 h-3.5" />} value={form.bank_name} placeholder="Optional" onChange={(v) => setField("bank_name", v)} />
              <TextField id="set-bank-account" label="Account Number" icon={<Hash className="w-3.5 h-3.5" />} value={form.bank_account} placeholder="Optional" mono inputMode="numeric" onChange={(v) => setField("bank_account", v)} />
              <TextField id="set-bank-ifsc" label="IFSC Code" icon={<Hash className="w-3.5 h-3.5" />} value={form.bank_ifsc} placeholder="Optional" mono onChange={(v) => setField("bank_ifsc", v)} />
              <TextField id="set-bank-branch" label="Bank Branch" icon={<Landmark className="w-3.5 h-3.5" />} value={form.bank_branch} placeholder="Optional" onChange={(v) => setField("bank_branch", v)} />
            </div>
          </SettingsCard>

          <SettingsCard icon={<Palette className="w-5 h-5" />} title="Appearance" subtitle="One accent colour drives the whole app: POS, invoices, receipts and the installed app">
            <ThemePicker value={form.accent_color} onChange={(v) => setField("accent_color", v)} />
          </SettingsCard>
        </div>

        <div className="flex flex-col gap-6 min-w-0">
          <SettingsCard icon={<Phone className="w-5 h-5" />} title="Contact Details" subtitle="Phone, email, address and links shown on bills and messages">
            <TextField id="set-phone" label="Contact Number" icon={<Phone className="w-3.5 h-3.5" />} value={form.phone} placeholder="8072575328 / 8778787656" inputMode="tel" onChange={(v) => setField("phone", v)} />
            <TextField id="set-email" label="Email ID" icon={<Mail className="w-3.5 h-3.5" />} value={form.email} placeholder="shop@example.com" onChange={(v) => setField("email", v)} />
            <TextAreaField id="set-address" rows={1} label="Shop Address" icon={<MapPin className="w-3.5 h-3.5" />} value={form.address} placeholder="Street, area, city, PIN" onChange={(v) => setField("address", v)} />
            <TextField id="set-location" label="City / Location" icon={<MapPin className="w-3.5 h-3.5" />} value={form.location} placeholder="Tiruppur, Tamil Nadu" onChange={(v) => setField("location", v)} />
            <TextField id="set-hours" label="Business Hours" icon={<Clock className="w-3.5 h-3.5" />} value={form.business_hours} placeholder="Open Daily" onChange={(v) => setField("business_hours", v)} />
            <TextField id="set-instagram" label="Instagram ID" icon={<Camera className="w-3.5 h-3.5" />} value={form.instagram_url} placeholder="Handle or profile link" onChange={(v) => setField("instagram_url", v)} />
            <TextField id="set-website" label="Website (on invoices)" icon={<Globe className="w-3.5 h-3.5" />} value={form.website} placeholder="Optional" onChange={(v) => setField("website", v)} />
          </SettingsCard>

          <SettingsCard icon={<FileText className="w-5 h-5" />} title="Invoice Options" subtitle="What customers see on their bills">
            <label className="flex items-start gap-2.5 cursor-pointer rounded-xl border border-[#000000]/10 p-3.5">
              <input
                type="checkbox"
                className="w-4 h-4 mt-0.5 shrink-0 accent-[var(--accent)] cursor-pointer"
                checked={form.collect_customer_gstin}
                onChange={(e) => setField("collect_customer_gstin", e.target.checked)}
              />
              <span className="text-xs font-semibold text-[#000000]">
                Ask for the customer&apos;s business name and GSTIN (PAN is filled from it) on GST bills
              </span>
            </label>
            <label className="block">
              <span className={labelCls}>Bank details printed on invoices</span>
              <select
                className={`${inputCls} cursor-pointer`}
                value={form.invoice_bank_source}
                onChange={(e) => setField("invoice_bank_source", e.target.value as ShopSettings["invoice_bank_source"])}
              >
                <option value="SHOP">Our shop&apos;s bank (entered above)</option>
                <option value="CUSTOMER">Customer&apos;s bank (entered on the billing screen)</option>
                <option value="NONE">Don&apos;t print bank details</option>
              </select>
            </label>
            <TextAreaField id="set-invoice-terms" label="Invoice Terms & Conditions (one per line)" icon={<FileText className="w-3.5 h-3.5" />} value={form.invoice_terms} placeholder="Optional. Leave blank to hide" onChange={(v) => setField("invoice_terms", v)} />
          </SettingsCard>

          <PasscodeSettings />
        </div>
      </div>

      <StaffAccessSettings />
    </div>
  );
}

/** A settings card: icon, title and one-line description, then its fields stacked evenly. */
function SettingsCard({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-[#FFFFFF] border border-[#000000]/10 rounded-2xl p-5 sm:p-6 shadow-sm">
      <div className="flex items-start gap-3 mb-5">
        <span className="mt-0.5 text-[#000000]">{icon}</span>
        <div>
          <h3 className="text-lg font-black text-[#000000] tracking-tight leading-tight">{title}</h3>
          <p className="text-xs font-medium text-[#000000]/55 mt-0.5">{subtitle}</p>
        </div>
      </div>
      <div className="flex flex-col gap-4">{children}</div>
    </section>
  );
}

/* ── Staff access: which panels each login can open ──────────────── */

const SHARED_ROW = "__shared__";

function PanelToggles({
  value,
  onChange,
  disabled,
}: {
  value: PosPanel[];
  onChange: (next: PosPanel[]) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {POS_PANELS.map(({ key, label }) => {
        const on = value.includes(key);
        return (
          <button
            key={key}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            onClick={() =>
              onChange(sanitizePanels(on ? value.filter((k) => k !== key) : [...value, key]))
            }
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider border transition-colors cursor-pointer disabled:opacity-50 ${
              on
                ? "bg-[var(--accent)] text-[var(--accent-on)] border-[var(--accent)]"
                : "bg-white text-[#000000]/55 border-[#000000]/15 hover:border-[var(--accent)]"
            }`}
          >
            {on && <Check className="w-3 h-3" />}
            {label}
          </button>
        );
      })}
    </div>
  );
}

function StaffAccessSettings() {
  const [loaded, setLoaded] = useState<{
    defaultPanels: PosPanel[];
    staff: StaffAccessRow[];
  } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  // Edited panels per row (SHARED_ROW = shared staff passcode); unsaved until Save.
  const [drafts, setDrafts] = useState<Record<string, PosPanel[]>>({});
  const [enabledDrafts, setEnabledDrafts] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const [adminCode, setAdminCode] = useState("");
  const [newCodes, setNewCodes] = useState<Record<string, string>>({});
  const [showCodes, setShowCodes] = useState<Record<string, boolean>>({});
  const [newStaffName, setNewStaffName] = useState("");
  const [staffBusy, setStaffBusy] = useState(false);
  const [staffMessage, setStaffMessage] = useState<string | null>(null);
  const [codeBusy, setCodeBusy] = useState<string | null>(null);
  const [codeStatus, setCodeStatus] = useState<{ id: string; tone: "ok" | "err"; text: string } | null>(
    null,
  );

  React.useEffect(() => {
    let cancelled = false;
    fetchStaffAccess()
      .then((data) => {
        if (cancelled) return;
        setLoaded(data);
        setLoadError(null);
      })
      .catch((err) => {
        console.error("Failed to load staff access:", err);
        if (!cancelled) setLoadError("Could not load staff. Check your connection.");
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  const panelsFor = (id: string, saved: PosPanel[]) => drafts[id] ?? saved;
  const enabledFor = (s: StaffAccessRow) => enabledDrafts[s.id] ?? s.enabled;
  const dirty = Object.keys(drafts).length > 0 || Object.keys(enabledDrafts).length > 0;

  const saveAccess = async () => {
    if (!loaded) return;
    setSaving(true);
    setStatus(null);
    try {
      const result = await saveStaffAccess({
        defaultPanels: panelsFor(SHARED_ROW, loaded.defaultPanels),
        staff: loaded.staff.map((s) => ({
          id: s.id,
          enabled: enabledFor(s),
          panels: panelsFor(s.id, s.panels),
        })),
      });
      if (!result.ok) {
        setStatus({ tone: "err", text: result.error });
        return;
      }
      setDrafts({});
      setEnabledDrafts({});
      setReloadTick((t) => t + 1);
      setStatus({ tone: "ok", text: "Access saved. Staff see changes next time the POS loads." });
    } catch (err) {
      console.error("Failed to save staff access:", err);
      setStatus({ tone: "err", text: "Could not save. Check your connection and try again." });
    } finally {
      setSaving(false);
    }
  };

  const changeStaffList = async (
    action: () => Promise<{ ok: true } | { ok: false; error: string }>,
    onDone: () => void,
  ) => {
    if (!adminCode.trim()) return setStaffMessage("Enter the admin passcode above first.");
    setStaffBusy(true);
    setStaffMessage(null);
    try {
      const result = await action();
      if (!result.ok) return setStaffMessage(result.error);
      onDone();
      setReloadTick((t) => t + 1);
    } catch (err) {
      console.error("Failed to update staff list:", err);
      setStaffMessage("Could not save. Check your connection and try again.");
    } finally {
      setStaffBusy(false);
    }
  };

  const addStaff = (e: React.FormEvent) => {
    e.preventDefault();
    changeStaffList(
      () => createStaffMember({ currentAdminPasscode: adminCode, name: newStaffName }),
      () => setNewStaffName(""),
    );
  };

  const deleteStaff = (s: StaffAccessRow) => {
    if (!confirm(`Delete ${s.name}? Their login will stop working.`)) return;
    changeStaffList(
      () => deleteStaffMember({ currentAdminPasscode: adminCode, staffId: s.id }),
      () => {
        // Drop unsaved edits for the deleted row.
        setDrafts((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => id !== s.id)));
        setEnabledDrafts((prev) =>
          Object.fromEntries(Object.entries(prev).filter(([id]) => id !== s.id)),
        );
      },
    );
  };

  const savePasscode = async (staffId: string, remove: boolean) => {
    const fail = (text: string) => setCodeStatus({ id: staffId, tone: "err", text });
    if (!adminCode.trim()) return fail("Enter the admin passcode above first.");
    const next = (newCodes[staffId] || "").trim();
    if (!remove && !next) return fail("Type the new passcode.");
    setCodeBusy(staffId);
    try {
      const result = await changeStaffPasscode({
        staffId,
        currentAdminPasscode: adminCode,
        newPasscode: remove ? null : next,
      });
      if (!result.ok) return fail(result.error);
      setNewCodes((prev) => ({ ...prev, [staffId]: "" }));
      setCodeStatus({
        id: staffId,
        tone: "ok",
        text: remove ? "Own passcode removed." : "Passcode saved.",
      });
      setReloadTick((t) => t + 1);
    } catch (err) {
      console.error("Failed to set staff passcode:", err);
      fail("Could not save. Check your connection and try again.");
    } finally {
      setCodeBusy(null);
    }
  };

  return (
    <div className="bg-[#FFFFFF] border border-[#000000]/10 rounded-2xl p-5 sm:p-6 shadow-sm">
      <h3 className="text-xs font-black uppercase tracking-widest text-[var(--accent)] flex items-center gap-2 mb-1">
        <Users className="w-4 h-4" /> Staff Access
      </h3>
      <p className="text-[10px] text-[#000000]/50 font-semibold mb-5">
        Switch on POS access for each staff member, give them their own passcode, and choose the
        panels they see. Staff without their own login use the shared staff passcode and its
        panels. Remember to press Save Access. Settings always stays admin-only.
      </p>

      {loadError ? (
        <p className="text-xs font-bold text-[#B91C1C]">{loadError}</p>
      ) : !loaded ? (
        <p className="text-xs font-semibold text-[#000000]/50 flex items-center gap-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading staff…
        </p>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-end mb-5">
          <div>
            <PasscodeField
              id="access-admin-code"
              label="Admin Passcode (needed to add staff and set passcodes)"
              value={adminCode}
              onChange={(v) => {
                setAdminCode(v);
                setCodeStatus(null);
              }}
              autoComplete="current-password"
            />
          </div>

          <form onSubmit={addStaff} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              aria-label="New staff member name"
              placeholder="New staff member name"
              maxLength={60}
              value={newStaffName}
              onChange={(e) => {
                setNewStaffName(e.target.value);
                setStaffMessage(null);
              }}
              className={`${inputCls} flex-1 min-w-[180px]`}
            />
            <button
              type="submit"
              disabled={staffBusy}
              className="inline-flex items-center gap-1.5 bg-[#000000] hover:bg-[#000000]/85 disabled:opacity-50 text-white text-[10px] font-extrabold uppercase tracking-wider px-3 py-2 rounded-lg cursor-pointer transition-colors"
            >
              {staffBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Users className="w-3.5 h-3.5" />}
              Add Staff
            </button>
            {staffMessage && (
              <span role="alert" className="text-[10px] font-bold uppercase tracking-wider text-[#B91C1C]">
                {staffMessage}
              </span>
            )}
          </form>
          </div>

          <div className="divide-y divide-[#000000]/10 border-y border-[#000000]/10">
            <div className="py-4">
              <p className="text-[11px] font-black uppercase tracking-wider text-[#000000]">
                Shared Staff Passcode
              </p>
              <p className="text-[10px] text-[#000000]/50 font-semibold mb-2.5">
                Anyone signing in with the shared staff passcode. Also the starting panels for staff
                you haven&apos;t customised.
              </p>
              <PanelToggles
                value={panelsFor(SHARED_ROW, loaded.defaultPanels)}
                onChange={(next) => {
                  setDrafts((prev) => ({ ...prev, [SHARED_ROW]: next }));
                  setStatus(null);
                }}
              />
            </div>

            {loaded.staff.length === 0 && (
              <p className="py-4 text-[11px] font-semibold text-[#000000]/55">
                No staff yet. Add a staff member above, then give each one a passcode and panels
                here.
              </p>
            )}

            {loaded.staff.map((s) => {
              const enabled = enabledFor(s);
              const canSignIn = s.isActive && enabled && s.hasPasscode;
              return (
              <div key={s.id} className="py-4">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label={`POS access for ${s.name}`}
                    onClick={() => {
                      setEnabledDrafts((prev) => ({ ...prev, [s.id]: !enabled }));
                      setStatus(null);
                    }}
                    className={`relative w-9 h-5 rounded-full shrink-0 transition-colors cursor-pointer ${
                      enabled ? "bg-[var(--accent)]" : "bg-[#000000]/20"
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                        enabled ? "translate-x-4" : ""
                      }`}
                    />
                  </button>
                  <p className="text-[11px] font-black uppercase tracking-wider text-[#000000]">
                    {s.name}
                  </p>
                  {s.role && (
                    <span className="text-[10px] font-semibold text-[#000000]/45">{s.role}</span>
                  )}
                  <span
                    className={`text-[9px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded border ${
                      canSignIn
                        ? "text-[#15803D] border-[#15803D]/30 bg-[#15803D]/5"
                        : !s.isActive || !enabled
                          ? "text-[#000000]/45 border-[#000000]/15"
                          : "text-[#B45309] border-[#B45309]/30 bg-[#B45309]/5"
                    }`}
                  >
                    {!s.isActive
                      ? "Inactive staff"
                      : !enabled
                        ? "POS access off"
                        : s.hasPasscode
                          ? "Can sign in"
                          : "Needs a passcode"}
                  </span>
                  <button
                    type="button"
                    onClick={() => deleteStaff(s)}
                    disabled={staffBusy}
                    className="ml-auto text-[10px] font-bold uppercase tracking-wider text-[#B91C1C] hover:underline px-2 py-1 cursor-pointer disabled:opacity-50"
                  >
                    Delete Staff
                  </button>
                </div>
                {s.isActive && enabled && !s.hasPasscode && (
                  <p className="text-[10px] text-[#B45309] font-semibold mb-2">
                    Set a passcode below so {s.name} can sign in with these panels.
                  </p>
                )}
                {s.isActive && !enabled && (
                  <p className="text-[10px] text-[#000000]/50 font-semibold mb-2">
                    Switch on to let {s.name} sign in with their own passcode.
                  </p>
                )}
                <div className={`mt-2 ${enabled ? "" : "opacity-50"}`}>
                  <PanelToggles
                    disabled={!enabled}
                    value={panelsFor(s.id, s.panels)}
                    onChange={(next) => {
                      setDrafts((prev) => ({ ...prev, [s.id]: next }));
                      setStatus(null);
                    }}
                  />
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <StaffCodeInput
                    show={!!showCodes[s.id]}
                    toggle={() => setShowCodes((p) => ({ ...p, [s.id]: !p[s.id] }))}
                    autoComplete="new-password"
                    aria-label={`New passcode for ${s.name}`}
                    placeholder={s.hasPasscode ? "New passcode" : "Set a passcode"}
                    value={newCodes[s.id] || ""}
                    onChange={(e) => {
                      setNewCodes((prev) => ({ ...prev, [s.id]: e.target.value }));
                      setCodeStatus(null);
                    }}
                    className={`${inputCls} font-mono py-2`}
                  />
                  <button
                    type="button"
                    onClick={() => savePasscode(s.id, false)}
                    disabled={codeBusy !== null}
                    className="inline-flex items-center gap-1.5 bg-[#000000] hover:bg-[#000000]/85 disabled:opacity-50 text-white text-[10px] font-extrabold uppercase tracking-wider px-3 py-2 rounded-lg cursor-pointer transition-colors"
                  >
                    {codeBusy === s.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <KeyRound className="w-3.5 h-3.5" />
                    )}
                    {s.hasPasscode ? "Change" : "Set"} Passcode
                  </button>
                  {s.hasPasscode && (
                    <button
                      type="button"
                      onClick={() => savePasscode(s.id, true)}
                      disabled={codeBusy !== null}
                      className="text-[10px] font-bold uppercase tracking-wider text-[#B91C1C] hover:underline px-2 py-2 cursor-pointer disabled:opacity-50"
                    >
                      Remove
                    </button>
                  )}
                  {codeStatus?.id === s.id && (
                    <span
                      role="status"
                      className={`inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider ${
                        codeStatus.tone === "ok" ? "text-[#15803D]" : "text-[#B91C1C]"
                      }`}
                    >
                      {codeStatus.tone === "ok" ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5" />
                      )}
                      {codeStatus.text}
                    </span>
                  )}
                </div>
              </div>
              );
            })}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={saveAccess}
              disabled={saving || !dirty}
              className="inline-flex items-center gap-2 bg-[#000000] hover:bg-[#000000]/85 disabled:opacity-50 text-white text-[11px] font-extrabold uppercase tracking-wider px-4 py-2.5 rounded-lg cursor-pointer transition-colors"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Save Access
            </button>
            {dirty && !status && (
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#B45309]">
                Unsaved changes
              </span>
            )}
            {status && (
              <span
                role="status"
                className={`inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider ${
                  status.tone === "ok" ? "text-[#15803D]" : "text-[#B91C1C]"
                }`}
              >
                {status.tone === "ok" ? <Check className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                {status.text}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/* ── Login passcodes (admin / staff) ─────────────────────────────── */

/** Compact passcode box with its own show / hide eye. */
function StaffCodeInput({
  show,
  toggle,
  className = "",
  ...rest
}: { show: boolean; toggle: () => void } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="relative w-full max-w-[220px]">
      <input {...rest} type={show ? "text" : "password"} className={`${className} w-full pr-9`} />
      <button
        type="button"
        onClick={toggle}
        aria-label={show ? "Hide passcode" : "Show passcode"}
        title={show ? "Hide passcode" : "Show passcode"}
        className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 text-[#000000]/45 hover:text-[var(--accent)] cursor-pointer"
      >
        {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
}

function PasscodeField({
  id,
  label,
  value,
  onChange,
  autoComplete,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "current-password" | "new-password";
}) {
  const [show, setShow] = useState(false);
  return (
    <div>
      <label className={labelCls} htmlFor={id}>
        {label}
      </label>
      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#000000]/30 pointer-events-none">
          <KeyRound className="w-3.5 h-3.5" />
        </span>
        <input
          id={id}
          type={show ? "text" : "password"}
          value={value}
          autoComplete={autoComplete}
          onChange={(e) => onChange(e.target.value)}
          className={`${inputCls} pl-9 pr-10 font-mono`}
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? "Hide passcode" : "Show passcode"}
          title={show ? "Hide passcode" : "Show passcode"}
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[#000000]/45 hover:text-[var(--accent)] cursor-pointer"
        >
          {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
}

function PasscodeSettings() {
  const [current, setCurrent] = useState("");
  const [drafts, setDrafts] = useState<Record<PasscodeRole, { next: string; confirm: string }>>({
    admin: { next: "", confirm: "" },
    staff: { next: "", confirm: "" },
  });
  const [busy, setBusy] = useState<PasscodeRole | null>(null);
  const [status, setStatus] = useState<{ role: PasscodeRole; tone: "ok" | "err"; text: string } | null>(
    null,
  );

  const setDraft = (role: PasscodeRole, field: "next" | "confirm", value: string) => {
    setDrafts((prev) => ({ ...prev, [role]: { ...prev[role], [field]: value } }));
    setStatus(null);
  };

  const save = async (role: PasscodeRole) => {
    const { next, confirm } = drafts[role];
    const fail = (text: string) => setStatus({ role, tone: "err", text });
    if (!current.trim()) return fail("Enter the current admin passcode first.");
    if (!next.trim()) return fail("Enter the new passcode.");
    if (next.replace(/\s/g, "") !== confirm.replace(/\s/g, "")) {
      return fail("The new passcode and confirmation don't match.");
    }
    setBusy(role);
    try {
      const result = await changePasscode({
        role,
        currentAdminPasscode: current,
        newPasscode: next,
      });
      if (!result.ok) return fail(result.error);
      setDrafts((prev) => ({ ...prev, [role]: { next: "", confirm: "" } }));
      // After changing the admin passcode, the old one no longer works.
      if (role === "admin") setCurrent("");
      setStatus({
        role,
        tone: "ok",
        text: role === "admin" ? "Admin passcode changed." : "Staff passcode changed.",
      });
    } catch (err) {
      console.error("Failed to change passcode:", err);
      fail("Could not save. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="bg-[#FFFFFF] border border-[#000000]/10 rounded-2xl p-5 sm:p-6 shadow-sm">
      <div className="flex items-start justify-between gap-3 mb-1">
        <h3 className="text-xs font-black uppercase tracking-widest text-[var(--accent)] flex items-center gap-2">
          <Lock className="w-4 h-4" /> Login Passcodes
        </h3>
      </div>
      <p className="text-[10px] text-[#000000]/50 font-semibold mb-5">
        Change the passcodes used to sign in to the POS. Every change needs the current admin
        passcode. People already signed in stay signed in.
      </p>

      <div className="grid grid-cols-1 gap-5 items-start">
      <div>
        <p className="text-[11px] font-black uppercase tracking-wider text-[#000000]">Verify It&apos;s You</p>
        <p className="text-[10px] text-[#000000]/50 font-semibold mb-3">Needed for either change.</p>
      <PasscodeField
        id="pass-current"
        label="Current Admin Passcode"
        value={current}
        onChange={(v) => {
          setCurrent(v);
          setStatus(null);
        }}
        autoComplete="current-password"
      />
      </div>

      {(
        [
          { role: "admin", title: "Admin Passcode", hint: "Full access, including Settings and reports." },
          {
            role: "staff",
            title: "Shared Staff Passcode",
            hint: "For staff without their own passcode. Their panels are set in Staff Access.",
          },
        ] as const
      ).map(({ role, title, hint }) => (
        <div key={role} className="pt-5 border-t border-[#000000]/10">
          <p className="text-[11px] font-black uppercase tracking-wider text-[#000000]">
            New {title}
          </p>
          <p className="text-[10px] text-[#000000]/50 font-semibold mb-3">{hint}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <PasscodeField
              id={`pass-${role}-new`}
              label="New Passcode"
              value={drafts[role].next}
              onChange={(v) => setDraft(role, "next", v)}
              autoComplete="new-password"
            />
            <PasscodeField
              id={`pass-${role}-confirm`}
              label="Confirm New Passcode"
              value={drafts[role].confirm}
              onChange={(v) => setDraft(role, "confirm", v)}
              autoComplete="new-password"
            />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => save(role)}
              disabled={busy !== null}
              className="inline-flex items-center gap-2 bg-[#000000] hover:bg-[#000000]/85 disabled:opacity-50 text-white text-[11px] font-extrabold uppercase tracking-wider px-4 py-2.5 rounded-lg cursor-pointer transition-colors"
            >
              {busy === role ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              Change {role === "admin" ? "Admin" : "Staff"} Passcode
            </button>
            {status?.role === role && (
              <span
                role="status"
                className={`inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider ${
                  status.tone === "ok" ? "text-[#15803D]" : "text-[#B91C1C]"
                }`}
              >
                {status.tone === "ok" ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5" />
                )}
                {status.text}
              </span>
            )}
          </div>
        </div>
      ))}
      </div>
    </div>
  );
}
