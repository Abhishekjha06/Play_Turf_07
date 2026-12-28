export function isSupabasePublicKey(key: string | undefined): boolean {
  if (!key) return false;
  if (key.startsWith("sb_publishable_")) return key.length > "sb_publishable_".length;
  if (!key.startsWith("eyJ")) return false;

  try {
    const [, payload] = key.split(".");
    const claims = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
    return claims.role === "anon";
  } catch {
    return false;
  }
}
