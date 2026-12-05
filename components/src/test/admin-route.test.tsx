import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminRoute } from "@/components/AdminRoute";
import { useAdminSession } from "@/admin/admin-session";

const { auth, authorize, listFactors, verifyTotp } = vi.hoisted(() => ({
  auth: { user: null as { user_id: string; role: string } | null, loading: true },
  authorize: vi.fn(),
  listFactors: vi.fn(),
  verifyTotp: vi.fn(),
}));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => auth }));
vi.mock("@/lib/supabase", () => ({
  getSupabase: async () => ({ rpc: authorize }),
  withTimeout: async <T,>(request: PromiseLike<T>) => request,
}));
vi.mock("@/admin/admin-mfa", () => ({ listFactors, verifyTotp }));

function AdminPage() {
  const { role } = useAdminSession();
  return <h1>Admin content for {role}</h1>;
}

let node: HTMLDivElement;
let root: Root;
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

async function render(path = "/admin/bookings?date=today") {
  await act(async () => root.render(
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/admin/*" element={<AdminRoute><AdminPage /></AdminRoute>} />
        <Route path="/login" element={<h1>Normal login</h1>} />
      </Routes>
    </MemoryRouter>,
  ));
}

function response(status: number, data: unknown = null, message = "") {
  authorize.mockReturnValue({ abortSignal: async () => ({ status, data, error: message ? { message } : null }) });
}

beforeEach(() => {
  authorize.mockReset();
  listFactors.mockResolvedValue([
    { id: "first", friendly_name: "Primary", factor_type: "totp", status: "verified" },
    { id: "second", friendly_name: "Backup", factor_type: "totp", status: "verified" },
  ]);
  verifyTotp.mockReset();
  auth.user = null;
  auth.loading = true;
  node = document.createElement("div");
  document.body.append(node);
  root = createRoot(node);
});

afterEach(() => {
  act(() => root.unmount());
  node.remove();
});

describe("admin entry", () => {
  it("waits for refresh to restore a session and renders the role from the server", async () => {
    await render();
    expect(node.textContent).toContain("Verifying admin access");
    expect(authorize).not.toHaveBeenCalled();
    auth.loading = false;
    auth.user = { user_id: "one", role: "user" };
    response(200, { user_id: "one", role: "support_admin", name: "Support" });
    await render();
    expect(authorize).toHaveBeenCalledWith("authorize_admin_route", { route_path: "/admin/bookings" });
    expect(node.textContent).toContain("Admin content for support_admin");
  });

  it("redirects a logged-out visitor to the normal login page", async () => {
    auth.loading = false;
    await render();
    expect(node.textContent).toBe("Normal login");
    expect(authorize).not.toHaveBeenCalled();
  });

  it.each(["user", "super_admin"])("shows Access Denied after a 403 with browser role %s", async role => {
    auth.loading = false;
    auth.user = { user_id: "one", role };
    response(403, null, "Access Denied");
    await render("/admin/finance");
    expect(node.textContent).toContain("Access Denied");
    expect(node.textContent).not.toContain("Admin content");
  });

  it("redirects an expired session even when the browser still has a user", async () => {
    auth.loading = false;
    auth.user = { user_id: "one", role: "admin" };
    response(401);
    await render();
    expect(node.textContent).toBe("Normal login");
  });

  it("removes the admin view after logout", async () => {
    auth.loading = false;
    auth.user = { user_id: "one", role: "admin" };
    response(200, { user_id: "one", role: "admin", name: "Admin" });
    await render();
    expect(node.textContent).toContain("Admin content");
    auth.user = null;
    await render();
    expect(node.textContent).toBe("Normal login");
  });

  it("shows an authenticator challenge only when requested by the server", async () => {
    auth.loading = false;
    auth.user = { user_id: "one", role: "admin" };
    response(403, null, "Authenticator verification required");
    await render();
    expect(node.textContent).toContain("Verify your authenticator");
    expect(node.textContent).not.toContain("Admin content");
  });

  it("checks the server again after the selected authenticator verifies", async () => {
    auth.loading = false;
    auth.user = { user_id: "one", role: "admin" };
    response(403, null, "Authenticator verification required");
    await render();
    const select = node.querySelector("select")!;
    const input = node.querySelector("input")!;
    await act(async () => {
      select.value = "second";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "123456");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    verifyTotp.mockResolvedValue(true);
    response(200, { user_id: "one", role: "admin", name: "Admin" });
    await act(async () => node.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(verifyTotp).toHaveBeenCalledWith("second", "123456");
    expect(authorize).toHaveBeenCalledTimes(2);
    expect(node.textContent).toContain("Admin content for admin");
  });
});
