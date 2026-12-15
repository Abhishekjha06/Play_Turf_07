export const emailOtpEnabled = import.meta.env.VITE_EMAIL_OTP_ENABLED === "true";
export const emailOtpEndpoint = (import.meta.env.VITE_EMAIL_OTP_API_ORIGIN?.trim().replace(/\/+$/, "") || "") + "/api/email-otp/";

export function safeAuthReturn(value: unknown, origin = window.location.origin): string {
  if (typeof value !== "string" || !value.startsWith("/") || [...value].some(character => character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 92)) return "/";
  try {
    const target = new URL(value, origin);
    if (target.origin !== origin || value.startsWith("//") || target.pathname.startsWith("//")) return "/";
    if (/^\/(?:(?:auth|admin|client)(?:\/|$)|(?:login(?:\/password)?|signup|forgot-password|reset-password)\/?$)/i.test(decodeURIComponent(target.pathname))) return "/";
    return target.pathname + target.search + target.hash;
  } catch {
    return "/";
  }
}

export class EmailOtpError extends Error {
  constructor(public code: string, public retryAfter = 0) {
    super(code);
  }
}

export async function otpRequest<T>(payload: Record<string, string>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(emailOtpEndpoint, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new EmailOtpError("network");
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !response.headers.get("Content-Type")?.includes("application/json")) {
    throw new EmailOtpError(result.error || "unavailable", result.retryAfter);
  }
  return result as T;
}
