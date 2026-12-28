import { expect, it } from "vitest";
import { isSupabasePublicKey } from "@/lib/supabase-public-key";

function legacyKeyWithRole(role: string) {
  const header = btoa(JSON.stringify({ typ: "JWT" }));
  const claims = btoa(JSON.stringify({ role }));
  return `${header}.${claims}.test-signature`;
}

it("allows a publishable key and existing legacy anon keys in the browser", () => {
  expect(isSupabasePublicKey("sb_publishable_test-key")).toBe(true);
  expect(isSupabasePublicKey(legacyKeyWithRole("anon"))).toBe(true);
});

it("rejects privileged or malformed keys in the browser", () => {
  expect(isSupabasePublicKey("sb_secret_test-key")).toBe(false);
  expect(isSupabasePublicKey(legacyKeyWithRole("service_role"))).toBe(false);
  expect(isSupabasePublicKey("eyJ.invalid")).toBe(false);
  expect(isSupabasePublicKey("sb_publishable_")).toBe(false);
  expect(isSupabasePublicKey(undefined)).toBe(false);
});
