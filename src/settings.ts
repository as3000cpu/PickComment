export interface Settings { theme: 'light' | 'dark' | 'system'; winners: number; backups: number }
const DEFAULTS: Settings = { theme: 'light', winners: 1, backups: 2 };

export function loadSettings(): Settings {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('settings') ?? '{}') }; } catch { return DEFAULTS; }
}
export function saveSettings(s: Settings) {
  try { localStorage.setItem('settings', JSON.stringify(s)); } catch { /* preferences are optional */ }
  applyTheme(s.theme);
}
export function applyTheme(theme: Settings['theme']) {
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
