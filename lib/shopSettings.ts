import { cache } from 'react';
import { sql } from './db';
import { ensureSchema } from './schema';
import type { ShopSettings } from './types';
import { DEFAULT_SHOP_SETTINGS, DEFAULT_ACCENT, normalizeHex } from './shopProfile';

// Re-exported so server modules can pull everything shop-related from one file.
export { DEFAULT_SHOP_SETTINGS, shopLogoSrc, shopAppIconSrc, formatPhone, DEFAULT_ACCENT, ACCENT_PRESETS, accentCssVars, isLightColor, normalizeHex, instagramUrl } from './shopProfile';

/** Single-row key so the profile is a singleton. */
const SETTINGS_ID = 'default';


const toSettings = (row: Record<string, unknown>): ShopSettings => ({
  owner_name: (row.owner_name as string) || DEFAULT_SHOP_SETTINGS.owner_name,
  shop_name: (row.shop_name as string) || DEFAULT_SHOP_SETTINGS.shop_name,
  tagline: (row.tagline as string) || DEFAULT_SHOP_SETTINGS.tagline,
  phone: (row.phone as string) || DEFAULT_SHOP_SETTINGS.phone,
  email: (row.email as string) || DEFAULT_SHOP_SETTINGS.email,
  address: (row.address as string) || DEFAULT_SHOP_SETTINGS.address,
  location: (row.location as string) || DEFAULT_SHOP_SETTINGS.location,
  instagram_url: (row.instagram_url as string) || DEFAULT_SHOP_SETTINGS.instagram_url,
  business_hours: (row.business_hours as string) || DEFAULT_SHOP_SETTINGS.business_hours,
  services: (row.services as string) || DEFAULT_SHOP_SETTINGS.services,
  gstin: (row.gstin as string) || DEFAULT_SHOP_SETTINGS.gstin,
  hsn_code: (row.hsn_code as string) || DEFAULT_SHOP_SETTINGS.hsn_code,
  bank_name: typeof row.bank_name === 'string' ? row.bank_name : DEFAULT_SHOP_SETTINGS.bank_name,
  bank_account: typeof row.bank_account === 'string' ? row.bank_account : DEFAULT_SHOP_SETTINGS.bank_account,
  bank_ifsc: typeof row.bank_ifsc === 'string' ? row.bank_ifsc : DEFAULT_SHOP_SETTINGS.bank_ifsc,
  bank_branch: typeof row.bank_branch === 'string' ? row.bank_branch : DEFAULT_SHOP_SETTINGS.bank_branch,
  invoice_terms: typeof row.invoice_terms === 'string' ? row.invoice_terms : DEFAULT_SHOP_SETTINGS.invoice_terms,
  website: (row.website as string) || '',
  collect_customer_gstin: row.collect_customer_gstin !== false,
  invoice_bank_source:
    row.invoice_bank_source === 'CUSTOMER' || row.invoice_bank_source === 'NONE' ? row.invoice_bank_source : 'SHOP',
  invoice_start_no: Number(row.invoice_start_no) > 0 ? Number(row.invoice_start_no) : 1,
  default_gst_pct: Number(row.default_gst_pct) > 0 ? Number(row.default_gst_pct) : DEFAULT_SHOP_SETTINGS.default_gst_pct,
  accent_color: normalizeHex((row.accent_color as string) || '') || DEFAULT_SHOP_SETTINGS.accent_color,
  logo_data_url: (row.logo_data_url as string) || null,
  updated_at: row.updated_at ? String(row.updated_at) : undefined,
});

/**
 * Read the shop profile, seeding defaults on first run. Never throws.
 * Cached per request: the root layout's viewport, metadata and body all read it.
 */
export const getShopSettings = cache(async (): Promise<ShopSettings> => {
  try {
    await ensureSchema();
    const rows = (await sql`SELECT * FROM shop_settings WHERE id = ${SETTINGS_ID}`) as Record<
      string,
      unknown
    >[];

    if (!rows || rows.length === 0) {
      const seeded = (await sql`
        INSERT INTO shop_settings (id, owner_name, shop_name, tagline, phone, email, address, location, instagram_url, business_hours, services, gstin, logo_data_url, accent_color)
        VALUES (
          ${SETTINGS_ID}, ${DEFAULT_SHOP_SETTINGS.owner_name}, ${DEFAULT_SHOP_SETTINGS.shop_name},
          ${DEFAULT_SHOP_SETTINGS.tagline}, ${DEFAULT_SHOP_SETTINGS.phone}, ${DEFAULT_SHOP_SETTINGS.email},
          ${DEFAULT_SHOP_SETTINGS.address}, ${DEFAULT_SHOP_SETTINGS.location}, ${DEFAULT_SHOP_SETTINGS.instagram_url},
          ${DEFAULT_SHOP_SETTINGS.business_hours}, ${DEFAULT_SHOP_SETTINGS.services}, ${DEFAULT_SHOP_SETTINGS.gstin},
          ${DEFAULT_SHOP_SETTINGS.logo_data_url}, ${DEFAULT_ACCENT}
        )
        ON CONFLICT (id) DO NOTHING
        RETURNING *
      `) as Record<string, unknown>[];
      return toSettings(seeded[0]);
    }

    return toSettings(rows[0]);
  } catch (err) {
    console.error('Failed to load shop settings:', err);
    return DEFAULT_SHOP_SETTINGS;
  }
});

/** Upsert the shop profile. */
export async function saveShopSettings(input: ShopSettings): Promise<ShopSettings> {
  await ensureSchema();
  const rows = (await sql`
    INSERT INTO shop_settings (
      id, owner_name, shop_name, tagline, phone, email, address, location,
      instagram_url, business_hours, services, gstin, hsn_code, default_gst_pct, logo_data_url, updated_at, accent_color,
      bank_name, bank_account, bank_ifsc, bank_branch, invoice_terms, website, invoice_start_no,
      collect_customer_gstin, invoice_bank_source
    )
    VALUES (
      ${SETTINGS_ID}, ${input.owner_name}, ${input.shop_name}, ${input.tagline},
      ${input.phone}, ${input.email}, ${input.address}, ${input.location},
      ${input.instagram_url}, ${input.business_hours}, ${input.services}, ${input.gstin},
      ${input.hsn_code}, ${input.default_gst_pct}, ${input.logo_data_url}, now(), ${input.accent_color},
      ${input.bank_name}, ${input.bank_account}, ${input.bank_ifsc}, ${input.bank_branch}, ${input.invoice_terms},
      ${input.website}, ${input.invoice_start_no},
      ${input.collect_customer_gstin}, ${input.invoice_bank_source}
    )
    ON CONFLICT (id) DO UPDATE SET
      owner_name = EXCLUDED.owner_name,
      shop_name = EXCLUDED.shop_name,
      tagline = EXCLUDED.tagline,
      phone = EXCLUDED.phone,
      email = EXCLUDED.email,
      address = EXCLUDED.address,
      location = EXCLUDED.location,
      instagram_url = EXCLUDED.instagram_url,
      business_hours = EXCLUDED.business_hours,
      services = EXCLUDED.services,
      gstin = EXCLUDED.gstin,
      hsn_code = EXCLUDED.hsn_code,
      default_gst_pct = EXCLUDED.default_gst_pct,
      bank_name = EXCLUDED.bank_name,
      bank_account = EXCLUDED.bank_account,
      bank_ifsc = EXCLUDED.bank_ifsc,
      bank_branch = EXCLUDED.bank_branch,
      invoice_terms = EXCLUDED.invoice_terms,
      website = EXCLUDED.website,
      invoice_start_no = EXCLUDED.invoice_start_no,
      collect_customer_gstin = EXCLUDED.collect_customer_gstin,
      invoice_bank_source = EXCLUDED.invoice_bank_source,
      logo_data_url = EXCLUDED.logo_data_url,
      accent_color = EXCLUDED.accent_color,
      updated_at = now()
    RETURNING *
  `) as Record<string, unknown>[];

  return toSettings(rows[0]);
}
