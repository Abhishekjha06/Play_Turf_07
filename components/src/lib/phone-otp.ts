import { getSupabase, withTimeout } from "@/lib/supabase";

export function normalizeLoginPhone(input: string): string | undefined {
  const value = input.trim().replace(/[\s()-]/g, "");
  if (/^[6-9]\d{9}$/.test(value)) return `+91${value}`;
  if (/^\+91\d{10}$/.test(value)) return /^\+91[6-9]\d{9}$/.test(value) ? value : undefined;
  if (!value.startsWith("+91") && /^\+[1-9]\d{7,14}$/.test(value)) return value;
}

export function sameAuthPhone(stored: string | undefined, requested: string) {
  return stored?.replace(/^\+/, "") === requested.slice(1);
}

export async function sendPhoneCode(phone: string, captchaToken?: string, accountId?: string) {
  const supabase = await getSupabase();
  if (accountId) {
    const { data, error } = await withTimeout(supabase.auth.getUser());
    if (error || data.user?.id !== accountId) throw new Error("Sign in again before changing your phone number.");
    if (data.user.phone_confirmed_at && sameAuthPhone(data.user.phone, phone)) {
      throw new Error("This number is already verified on your account.");
    }
    const { data: updated, error: updateError } = await supabase.auth.updateUser({ phone });
    if (updateError) throw updateError;
    if (sameAuthPhone(updated?.user?.phone, phone)) {
      throw new Error("This project could not start SMS confirmation.");
    }
    return;
  }

  const { error } = await supabase.auth.signInWithOtp({
    phone,
    options: { channel: "sms", shouldCreateUser: false, captchaToken },
  });
  if (error && error.code !== "user_not_found" && error.code !== "otp_disabled" && error.code !== "signup_disabled") throw error;
}

export async function verifyPhoneCode(phone: string, token: string, accountId?: string) {
  const supabase = await getSupabase();
  if (accountId) {
    const { data, error } = await withTimeout(supabase.auth.getUser());
    if (error || data.user?.id !== accountId) throw new Error("Sign in again before verifying your phone number.");
  }
  const { data, error } = await supabase.auth.verifyOtp({ phone, token, type: accountId ? "phone_change" : "sms" });
  if (error) throw error;
  if (!data.user?.phone_confirmed_at || !sameAuthPhone(data.user.phone, phone) ||
      (accountId ? data.user.id !== accountId : !data.session)) {
    if (!accountId && data.session) await supabase.auth.signOut({ scope: "local" });
    throw new Error("Could not confirm the verified phone number. Try again.");
  }
  return data.user;
}

export function phoneCodeError(error: unknown, verifying: boolean): { message: string; rateLimited?: boolean } {
  const problem = error as { code?: string; status?: number; message?: string };
  if (problem?.status === 429) return { message: "Too many requests. Wait a minute and try again.", rateLimited: true };
  switch (problem?.code) {
    case "phone_provider_disabled":
    case "sms_send_failed":
      return { message: "SMS delivery is currently unavailable. Try another sign-in method." };
    case "captcha_failed":
      return { message: "Complete the security check again." };
    case "otp_expired":
    case "invalid_credentials":
      return { message: "That code is incorrect or expired. Try again or request a new code." };
    case "phone_exists":
    case "user_already_exists":
      return { message: "This number could not be verified for your account. Use another number." };
    default:
      return { message: !problem?.code && problem instanceof Error && problem.name === "Error"
        ? problem.message : verifying ? "Could not verify the code. Try again." : "Could not send an SMS. Try again shortly." };
  }
}
