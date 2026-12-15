import type { User } from "@supabase/supabase-js";
import { safeAuthReturn } from "@/lib/email-otp";
import { policyVersion } from "@/lib/legal-content.shared.mjs";

export function termsAcceptance() {
  return { terms_version: policyVersion, terms_accepted_at: new Date().toISOString() };
}

export function hasCurrentTerms(user: Pick<User, "user_metadata">) {
  const acceptedAt = user.user_metadata?.terms_accepted_at;
  return user.user_metadata?.terms_version === policyVersion &&
    typeof acceptedAt === "string" && Number.isFinite(Date.parse(acceptedAt));
}

export function termsAcceptancePath(destination: string) {
  return `/auth/accept-terms?${new URLSearchParams({ next: safeAuthReturn(destination) })}`;
}
