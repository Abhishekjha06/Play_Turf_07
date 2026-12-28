import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
  localStorage.removeItem("playturf.auth");
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it("keeps public catalog reads on the public key after a customer signs in", async () => {
  const publicKey = "sb_publishable_test-public-key";
  const customerToken = "test-customer-token";
  const requests: Array<{ path: string; authorization: string | null }> = [];
  vi.stubEnv("VITE_SUPABASE_URL", "https://catalog-test.supabase.co");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", publicKey);
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, options?: RequestInit) => {
    const { pathname } = new URL(String(input));
    requests.push({ path: pathname, authorization: new Headers(options?.headers).get("authorization") });
    if (pathname === "/auth/v1/token") {
      return Response.json({
        access_token: customerToken,
        refresh_token: "test-refresh-token",
        expires_in: 3600,
        token_type: "bearer",
        user: { id: "test-customer" },
      });
    }
    return Response.json([]);
  });

  const [{ api }, { getOffers }, { getSupabase }] = await Promise.all([
    import("@/lib/api"),
    import("@/services/offerService"),
    import("@/lib/supabase"),
  ]);
  const loadCatalog = () => Promise.all([
    api.listTurfs(), api.listTurfs({ city: "Mumbai" }), api.listBanners(), api.listEventBanners(), getOffers(),
    api.listReviewStats(),
  ]);
  const restRequests = () => requests.filter(({ path }) => path.startsWith("/rest/v1/"));

  await loadCatalog();
  const before = restRequests();
  const supabase = await getSupabase();
  const { error } = await supabase.auth.signInWithPassword({ email: "customer@example.test", password: "test-password" });
  expect(error).toBeNull();
  // Force the signed-in read past the one-minute review cache.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + 61_000);
  await loadCatalog();
  const after = restRequests().slice(before.length);
  await supabase.from("bookings").select("id");
  await supabase.auth.stopAutoRefresh();

  expect(before.map(({ path }) => path).sort()).toEqual([
    "/rest/v1/banners", "/rest/v1/event_banners", "/rest/v1/offers", "/rest/v1/reviews", "/rest/v1/turfs", "/rest/v1/turfs",
  ]);
  expect(before.every(({ authorization }) => authorization === `Bearer ${publicKey}`)).toBe(true);
  expect(after).toEqual(before);
  expect(restRequests().slice(before.length + after.length)).toEqual([
    { path: "/rest/v1/bookings", authorization: `Bearer ${customerToken}` },
  ]);
});
