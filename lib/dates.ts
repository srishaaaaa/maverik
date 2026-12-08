/** The shop's calendar date (India) as YYYY-MM-DD. toISOString() gives the UTC date, a day behind before 5:30 am. */
export const istDate = (value: string | Date = new Date()): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(value));
