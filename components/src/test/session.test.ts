import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { auth, clearSupabaseCache, loadSessionProfile } = vi.hoisted(() => ({
  auth: { getSession: vi.fn(), getUser: vi.fn(), signOut: vi.fn(), onAuthStateChange: vi.fn() },
  clearSupabaseCache: vi.fn(),
  loadSessionProfile: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  getSupabase: async () => ({ auth }),
  withTimeout: (request: PromiseLike<unknown>) => request,
  clearSupabaseCache,
}));
vi.mock("@/lib/session-profile", () => ({ loadSessionProfile }));
vi.mock("@/lib/api", async () => {
  const { logout } = await import("@/lib/api/auth");
  return { api: { logout } };
});

const account = { id: "player-1", email: "player@example.com", user_metadata: {} };
let onAuthChange: (event: AuthChangeEvent, session: Session | null) => void;
let store: typeof import("@/lib/auth");
let restoreOnlineListener: () => void;

beforeEach(async () => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.useFakeTimers();
  const recordListeners = vi.spyOn(window, "addEventListener");
  restoreOnlineListener = () => {
    const listener = recordListeners.mock.calls.find(([event]) => event === "online")?.[1];
    if (listener) window.removeEventListener("online", listener);
    recordListeners.mockRestore();
  };
  auth.getSession.mockResolvedValue({ data: { session: { user: account } }, error: null });
  auth.getUser.mockResolvedValue({ data: { user: account }, error: null });
  auth.signOut.mockResolvedValue({ error: null });
  auth.onAuthStateChange.mockImplementation(callback => { onAuthChange = callback; });
  loadSessionProfile.mockResolvedValue({ data: { avatar_id: "saved-avatar" }, error: null });
  store = await import("@/lib/auth");
});

afterEach(() => {
  restoreOnlineListener();
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("browser session lifecycle", () => {
  it("restores a signed-out browser without making an auth request or signing out", async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });

    await store.refreshUser();

    expect(store.getUser()).toBeNull();
    expect(store.isLoading()).toBe(false);
    expect(auth.getUser).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it("does not restore a locally stored user that Supabase rejects", async () => {
    auth.getUser.mockResolvedValue({ data: { user: null }, error: { status: 401 } });

    await store.refreshUser();

    expect(store.getUser()).toBeNull();
    expect(loadSessionProfile).not.toHaveBeenCalled();
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("keeps a verified account through a network interruption and revalidates on reconnect", async () => {
    await store.refreshUser();
    expect(store.getUser()).toMatchObject({ user_id: account.id, avatar_id: "saved-avatar" });

    auth.getUser.mockRejectedValueOnce(new Error("Offline"));
    await store.refreshUser();
    expect(store.getUser()?.user_id).toBe(account.id);
    expect(store.isLoading()).toBe(false);
    expect(auth.signOut).not.toHaveBeenCalled();

    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    expect(auth.getUser).toHaveBeenCalledTimes(3);
  });

  it("ignores a pending account response after sign-out from another window", async () => {
    await store.refreshUser();
    let finishValidation!: (result: unknown) => void;
    auth.getUser.mockReturnValueOnce(new Promise(resolve => { finishValidation = resolve; }));
    const pendingRefresh = store.refreshUser();
    await vi.advanceTimersByTimeAsync(0);
    onAuthChange("SIGNED_OUT", null);
    expect(store.getUser()).toBeNull();

    finishValidation({ data: { user: account }, error: null });
    await pendingRefresh;
    expect(store.getUser()).toBeNull();
    expect(clearSupabaseCache).toHaveBeenCalled();
  });

  it("clears the previous account while verifying a new session", async () => {
    await store.refreshUser();
    const nextAccount = { ...account, id: "player-2" };
    const nextSession = { user: nextAccount } as Session;
    auth.getSession.mockResolvedValue({ data: { session: nextSession }, error: null });
    auth.getUser.mockResolvedValue({ data: { user: nextAccount }, error: null });

    onAuthChange("SIGNED_IN", nextSession);
    expect(store.getUser()).toBeNull();
    expect(store.isLoading()).toBe(true);

    await vi.advanceTimersByTimeAsync(0);
    expect(store.getUser()?.user_id).toBe(nextAccount.id);
    expect(store.isLoading()).toBe(false);
  });

  it("uses local scope when the user chooses Sign out", async () => {
    await store.refreshUser();
    await store.signOut();

    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(store.getUser()).toBeNull();
  });
});
