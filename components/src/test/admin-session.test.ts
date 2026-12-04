import { beforeEach, describe, expect, it, vi } from "vitest";

const supabase = vi.hoisted(() => ({
  auth: {
    getSession: vi.fn(),
    getUser: vi.fn(),
    onAuthStateChange: vi.fn(),
    signInWithPassword: vi.fn(),
    signOut: vi.fn(),
  },
  from: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  getSupabase: async () => supabase,
  withTimeout: async <T>(request: PromiseLike<T>) => request,
  clearSupabaseCache: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: {} }));
vi.mock("@/lib/avatars", () => ({ DEFAULT_AVATAR_ID: "default-avatar" }));

const account = { id: "admin-id", email: "admin@example.test", email_confirmed_at: "2026-01-01" };
const verified = { data: { user: account }, error: null };
const profile = { data: { role: "admin", full_name: "Admin", avatar_id: null }, error: null };
const savedSession = { data: { session: { user: account } } };

function defer<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  supabase.auth.getSession.mockResolvedValue(savedSession);
  supabase.auth.getUser.mockResolvedValue(verified);
  supabase.from.mockReturnValue({
    select: vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({ maybeSingle: vi.fn().mockResolvedValue(profile) }),
    }),
  });
});

describe("administrator session", () => {
  it("waits for a newer auth event before returning from an explicit refresh", async () => {
    const { refreshUser, getUser } = await import("@/lib/auth");
    const oldValidation = defer<typeof verified>();
    const newValidation = defer<typeof verified>();
    supabase.auth.getUser.mockReturnValueOnce(oldValidation.promise).mockReturnValueOnce(newValidation.promise);
    let finished = false;
    const explicit = refreshUser().then(() => { finished = true; });
    await vi.waitFor(() => expect(supabase.auth.getUser).toHaveBeenCalledTimes(1));
    const listener = supabase.auth.onAuthStateChange.mock.calls[0][0];
    listener("SIGNED_IN", savedSession.data.session);
    await vi.waitFor(() => expect(supabase.auth.getUser).toHaveBeenCalledTimes(2));

    oldValidation.resolve(verified);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(finished).toBe(false);
    expect(getUser()?.role).toBe("user");
    newValidation.resolve(verified);
    await explicit;
    expect(getUser()?.role).toBe("admin");
  });

  it("loads the verified role when the older profile schema has no avatar column", async () => {
    const { refreshUser, getUser } = await import("@/lib/auth");
    const select = vi.fn((columns: string) => ({
      eq: () => ({
        maybeSingle: async () => columns.includes("avatar_id")
          ? { data: null, error: { code: "42703" } }
          : profile,
      }),
    }));
    supabase.from.mockReturnValue({ select });
    await refreshUser();
    expect(select.mock.calls.map(([columns]) => columns)).toEqual(["role, full_name, avatar_id", "role, full_name"]);
    expect(getUser()?.role).toBe("admin");
  });

  it("rejects a regular account even if its legacy admin flag is set", async () => {
    const { adminPasswordSignIn } = await import("@/lib/api/auth");
    supabase.auth.signInWithPassword.mockResolvedValue(verified);
    supabase.from.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { role: "user", is_suspended: false, is_admin: true }, error: null }),
        }),
      }),
    });
    const loadUser = vi.fn();
    await expect(adminPasswordSignIn(account.email, "example-password", loadUser)).rejects.toThrow("Only administrators");
    expect(loadUser).not.toHaveBeenCalled();
    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });
});
