import { act } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import AuthCallbackRoute from "@/pages/AuthCallbackRoute";
import { signInWithGoogle } from "@/services/authService";
import { saveOAuthReturn, takeOAuthReturn } from "@/lib/admin-auth-return";
import { termsAcceptance } from "@/lib/terms-acceptance";

const { auth, refreshUser, prepareSignInProfile, toastError } = vi.hoisted(() => ({
  auth: { signInWithOAuth: vi.fn(), initialize: vi.fn(), getSession: vi.fn() },
  refreshUser: vi.fn(),
  prepareSignInProfile: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  getSupabase: async () => ({ auth }),
  withTimeout: (request: Promise<unknown>) => request,
  getRecoveryAccessToken: () => undefined,
}));
vi.mock("@/lib/auth", () => ({ getUser: () => ({ user_id: "chosen-account" }), refreshUser }));
vi.mock("@/lib/session-profile", () => ({ prepareSignInProfile }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: toastError } }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

async function renderCallback() {
  window.history.replaceState(null, "", "/auth/callback/?code=test-code");
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () => root.render(
      <BrowserRouter>
        <Routes>
          <Route path="/auth/callback" element={<AuthCallbackRoute />} />
          <Route path="/login" element={<div>Sign in</div>} />
          <Route path="/bookings" element={<div>Bookings</div>} />
          <Route path="/auth/accept-terms" element={<div>Accept terms</div>} />
        </Routes>
      </BrowserRouter>,
    ));
  } finally {
    act(() => root.unmount());
  }
}

afterEach(() => {
  saveOAuthReturn();
  window.history.replaceState(null, "", "/");
  vi.resetAllMocks();
});

describe("Google account selection", () => {
  it("requests Google's account picker and the same-origin callback", async () => {
    auth.signInWithOAuth.mockResolvedValue({ data: null, error: new Error("Unavailable") });

    await expect(signInWithGoogle("/bookings")).rejects.toThrow("Unavailable");

    expect(auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback/`,
        queryParams: { prompt: "select_account" },
        skipBrowserRedirect: true,
      },
    });
    expect(takeOAuthReturn()).toBeUndefined();
  });

  it("starts sign-in again if the code was not exchanged and a previous session exists", async () => {
    auth.initialize.mockResolvedValue({ error: null });
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: "previous-account" } } }, error: null });
    saveOAuthReturn("/bookings");

    await renderCallback();

    expect(window.location.pathname).toBe("/login");
    expect(window.location.search).toBe("");
    expect(auth.getSession).not.toHaveBeenCalled();
    expect(refreshUser).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith("Could not finish signing in. Please start sign-in again.");
  });

  it("prepares the chosen account and restores the requested page after the exchange", async () => {
    auth.initialize.mockImplementation(async () => {
      window.history.replaceState(window.history.state, "", "/auth/callback/");
      return { error: null };
    });
    const user = { id: "chosen-account", email_confirmed_at: "2026-01-01", user_metadata: termsAcceptance() };
    auth.getSession.mockResolvedValue({ data: { session: { user } }, error: null });
    prepareSignInProfile.mockResolvedValue({ error: null });
    saveOAuthReturn("/bookings");

    await renderCallback();

    expect(prepareSignInProfile).toHaveBeenCalledWith({ auth }, user);
    expect(refreshUser).toHaveBeenCalledOnce();
    expect(window.location.pathname).toBe("/bookings");
    expect(window.location.search).toBe("");
  });

  it("asks a customer with an older policy version to accept before continuing", async () => {
    auth.initialize.mockImplementation(async () => {
      window.history.replaceState(window.history.state, "", "/auth/callback/");
      return { error: null };
    });
    const user = { id: "chosen-account", email_confirmed_at: "2026-01-01", user_metadata: { ...termsAcceptance(), terms_version: "previous" } };
    auth.getSession.mockResolvedValue({ data: { session: { user } }, error: null });
    prepareSignInProfile.mockResolvedValue({ error: null });
    saveOAuthReturn("/bookings");

    await renderCallback();

    expect(window.location.pathname).toBe("/auth/accept-terms");
    expect(new URLSearchParams(window.location.search).get("next")).toBe("/bookings");
  });
});
