import { safeAuthReturn } from "@/lib/email-otp";

const oauthReturnKey = "playturf:admin-oauth-return";

export function getAdminReturn(search: string): string | undefined {
  const target = safeAuthReturn(new URLSearchParams(search).get("next"));
  const pathname = new URL(target, window.location.origin).pathname;
  if (/^\/admin(?:\/|$)/i.test(pathname) && !/^\/admin\/login\/?$/i.test(pathname)) return target;
}

export function saveAdminOAuthReturn(target?: string) {
  try {
    if (target) sessionStorage.setItem(oauthReturnKey, target);
    else sessionStorage.removeItem(oauthReturnKey);
  } catch {
    // OAuth can still finish when browser storage is unavailable.
  }
}

export function takeAdminOAuthReturn(): string | undefined {
  try {
    const target = sessionStorage.getItem(oauthReturnKey);
    sessionStorage.removeItem(oauthReturnKey);
    return target ? getAdminReturn(new URLSearchParams({ next: target }).toString()) : undefined;
  } catch {
    return undefined;
  }
}
