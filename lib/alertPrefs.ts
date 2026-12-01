// Low-stock alert preferences. Stored per device (browser), since sound is a
// property of the counter's machine rather than of the shop.

export type LowStockAlertPrefs = {
  popup: boolean; // show the low-stock popup when opening Inventory
  sound: boolean; // play a short beep with the popup
};

const KEY = "pos_low_stock_alert_prefs";
const DEFAULTS: LowStockAlertPrefs = { popup: true, sound: true };

export function readLowStockPrefs(): LowStockAlertPrefs {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULTS, ...(JSON.parse(raw) as Partial<LowStockAlertPrefs>) } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

export function writeLowStockPrefs(prefs: LowStockAlertPrefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // Storage unavailable (private mode) — defaults apply next time.
  }
}

/** One short two-tone beep. */
export function playBeep(): void {
  try {
    const ctx = new AudioContext();
    const beep = (freq: number, at: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.2, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.2);
    };
    const t = ctx.currentTime;
    beep(880, t);
    beep(1175, t + 0.22);
    window.setTimeout(() => ctx.close().catch(() => {}), 800);
  } catch {
    // No audio support — the popup still shows.
  }
}
