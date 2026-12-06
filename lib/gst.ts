/** GSTIN: 2-digit state code, 10-char PAN, entity digit, "Z", check character. */
export const GSTIN_RE = /^(0[1-9]|[12]\d|3[0-8])[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** HSN codes are 4, 6 or 8 digits; SAC codes (services) are 6 digits. */
export const HSN_RE = /^\d{4}(\d{2}(\d{2})?)?$/;

export const normalizeGstin = (v: string): string => (v || "").replace(/\s+/g, "").toUpperCase();
export const normalizeHsn = (v: string): string => (v || "").replace(/\s+/g, "");

const STATES: Record<string, string> = {
  "01": "Jammu & Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh",
  "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh",
  "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur",
  "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal",
  "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat",
  "26": "Dadra & Nagar Haveli and Daman & Diu", "27": "Maharashtra", "29": "Karnataka", "30": "Goa",
  "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry",
  "35": "Andaman & Nicobar Islands", "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh",
};

/** "33-TAMIL NADU": from the shop's GSTIN state code, Tamil Nadu when none is set. */
export const placeOfSupply = (gstin: string): string => {
  const code = normalizeGstin(gstin).slice(0, 2);
  return STATES[code] ? `${code}-${STATES[code].toUpperCase()}` : "33-TAMIL NADU";
};
