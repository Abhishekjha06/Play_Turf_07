/**
 * Supabase Auth MFA (TOTP authenticator app) helpers for the admin panel.
 *
 * Admin entry challenges a verified authenticator, and Supabase upgrades
 * the session to AAL2. The database enforces the requirement.
 */
import { createPasswordVerificationClient, getSupabase } from "@/lib/supabase";
import type { AuthenticatorAssuranceLevels, Factor } from "@supabase/supabase-js";

export type AalStatus = {
  current: AuthenticatorAssuranceLevels;
  required: AuthenticatorAssuranceLevels;
  mfaEnabled: boolean;
};

export async function getAalStatus(): Promise<AalStatus> {
  const supabase = await getSupabase();
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error) throw error;
  return {
    current: data?.currentLevel ?? "aal1",
    required: data?.nextLevel ?? "aal1",
    mfaEnabled: !!data && data.currentLevel === "aal2",
  };
}

export async function listFactors(): Promise<Factor[]> {
  const supabase = await getSupabase();
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw error;
  return (data?.all as Factor[]) || [];
}

/** Begin TOTP enrollment — returns the otpauth URI + secret for the QR. */
export async function enrollTotpStart(friendlyName = "PlayTurf Admin") {
  const supabase = await getSupabase();
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName,
  });
  if (error) throw error;
  return data; // { id, type: 'totp', totp: { qr_code, secret, uri } }
}

/** Challenge + verify a TOTP factor. Returns true on success. */
export async function verifyTotp(factorId: string, code: string): Promise<boolean> {
  const supabase = await getSupabase();
  const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
    factorId,
  });
  if (challengeError || !challenge) throw challengeError || new Error("Could not start MFA challenge");

  const { error: verifyError } = await supabase.auth.mfa.verify({
    factorId,
    challengeId: challenge.id,
    code: code.replace(/\s/g, ""),
  });
  if (verifyError) {
    // Wrong code — caller shows a retry; the challenge stays usable once.
    if (verifyError.message?.toLowerCase().includes("invalid")) return false;
    throw verifyError;
  }
  return true;
}

/** Enroll + immediately verify in one step (Security Center onboarding). */
export async function enrollTotpVerify(factorId: string, code: string): Promise<boolean> {
  return verifyTotp(factorId, code);
}

export async function unenrollFactor(factorId: string): Promise<void> {
  const supabase = await getSupabase();
  const { error } = await supabase.auth.mfa.unenroll({ factorId });
  if (error) throw error;
}

/**
 * Re-authenticate the current admin (password step-up for high-risk actions).
 * Returns true when the password matches the signed-in admin's account.
 */
export async function reauthenticateAdmin(password: string, captchaToken?: string): Promise<boolean> {
  const supabase = await getSupabase();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) return false;
  // Keep the active admin session and its AAL2 when checking the password.
  const verifier = createPasswordVerificationClient();
  const { data, error } = await verifier.auth.signInWithPassword({
    email: user.email,
    password,
    options: { captchaToken },
  });
  if (error || !data.session) return false;
  await verifier.auth.signOut({ scope: "local" });
  return data.user?.id === user.id;
}
