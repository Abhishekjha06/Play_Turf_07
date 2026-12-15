import { safeAuthReturn } from "@/lib/email-otp";

const oauthReturnKey = "playturf:oauth-return";

export function saveOAuthReturn(target?: string) {
  try {
    if (target) sessionStorage.setItem(oauthReturnKey, target);
    else sessionStorage.removeItem(oauthReturnKey);
  } catch {
    // OAuth can still finish when browser storage is unavailable.
  }
}

export function takeOAuthReturn(): string | undefined {
  try {
    const target = sessionStorage.getItem(oauthReturnKey);
    sessionStorage.removeItem(oauthReturnKey);
    return target ? safeAuthReturn(target) : undefined;
  } catch {
    return undefined;
  }
}
