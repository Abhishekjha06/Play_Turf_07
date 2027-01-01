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

it("projects paginated venue listings and shares a public reviews request", async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://catalog-test.supabase.co");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "sb_publishable_test-public-key");
  const fetchMock = vi.fn(async (input: RequestInfo | URL, _options?: RequestInit) => {
    const url = new URL(String(input));
    return Response.json(url.pathname.endsWith("/reviews") ? [{ turf_id: "venue-1", rating: 5 }] : []);
  });
  vi.stubGlobal("fetch", fetchMock);
  const { listTurfListings, listReviewStats } = await import("@/lib/api/turfs");
  const { signal } = new AbortController();
  const [statsA, statsB] = await Promise.all([
    listReviewStats(), listReviewStats(),
    listTurfListings({ city: "Mumbai" }, signal, { offset: 24, size: 25 }),
  ]);
  expect(statsA.get("venue-1")).toEqual({ avg: 5, count: 1 });
  expect(statsA).toBe(statsB);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  const [input, options] = fetchMock.mock.calls.find(([url]) => String(url).includes("/turfs?"))!;
  const { searchParams } = new URL(String(input));
  expect(searchParams.get("select")).toContain("image");
  expect(searchParams.get("select")).not.toContain("gallery");
  expect(searchParams.get("status")).toBe("eq.published");
  expect(searchParams.get("city")).toBe("eq.Mumbai");
  expect(searchParams.get("order")).toBe("id.asc");
  expect(searchParams.get("offset")).toBe("24");
  expect(searchParams.get("limit")).toBe("25");
  expect(options?.signal).toBe(signal);
});
