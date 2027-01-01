const storageKey = "playturf.analytics-consent";
const changeEvent = "playturf:analytics-consent";
let sessionPreference = false;

export const analyticsConfigured = Boolean(import.meta.env.VITE_GA4_ID || import.meta.env.VITE_POSTHOG_KEY || import.meta.env.VITE_VITALS_ENDPOINT);

export function browserAllowsAnalytics(): boolean {
  const browser = navigator as Navigator & { globalPrivacyControl?: boolean };
  return browser.globalPrivacyControl !== true && browser.doNotTrack !== "1";
}

export function analyticsAllowed(): boolean {
  if (!browserAllowsAnalytics()) return false;
  try {
    return localStorage.getItem(storageKey) === "granted";
  } catch {
    return sessionPreference;
  }
}

export function setAnalyticsConsent(granted: boolean): void {
  sessionPreference = granted;
  try {
    localStorage.setItem(storageKey, granted ? "granted" : "denied");
  } catch { /* Use the in-memory preference when browser storage is blocked. */ }
  window.dispatchEvent(new Event(changeEvent));
}

export function subscribeAnalyticsConsent(update: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === storageKey || event.key === null) update();
  };
  window.addEventListener(changeEvent, update);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(changeEvent, update);
    window.removeEventListener("storage", onStorage);
  };
}
