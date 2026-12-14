import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation, useNavigate, type NavigateFunction } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MultiRoleLoginModal } from "@/components/MultiRoleLoginModal";

const auth = vi.hoisted(() => ({
  user: { user_id: "account-id", role: "client", email: "account@example.test" },
  loading: false,
}));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => auth }));
vi.mock("@/lib/auth", () => ({ signOut: vi.fn() }));

let root: Root;
let container: HTMLDivElement;
let navigate: NavigateFunction;
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function Page() {
  navigate = useNavigate();
  const { pathname } = useLocation();
  return <><MultiRoleLoginModal /><main>{pathname}</main></>;
}

async function mount(path: string) {
  await act(async () => root.render(
    <MemoryRouter initialEntries={[path]}>
      <Page />
    </MemoryRouter>,
  ));
}

beforeEach(() => {
  sessionStorage.clear();
  auth.user.role = "client";
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("post-login role chooser", () => {
  it.each(["super_admin", "admin", "content_admin", "user"])("keeps clicks available for %s", async role => {
    auth.user.role = role;
    await mount("/");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => navigate("/admin"));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.style.pointerEvents).not.toBe("none");
  });

  it("releases the modal lock when a client navigates to the Admin Panel", async () => {
    await mount("/");
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.classList.contains("fixed")).toBe(true);
    expect(dialog?.classList.contains("relative")).toBe(false);
    expect(document.body.style.pointerEvents).toBe("none");

    await act(async () => navigate("/admin/bookings"));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.style.pointerEvents).not.toBe("none");
    expect(document.body.hasAttribute("data-scroll-locked")).toBe(false);
  });

  it("still lets a venue client continue to the client dashboard", async () => {
    await mount("/");
    const button = Array.from(document.querySelectorAll('[role="dialog"] button'))
      .find(element => element.textContent?.includes("Continue as Client"));
    expect(button).toBeDefined();
    await act(async () => (button as HTMLButtonElement).click());

    expect(container.querySelector("main")?.textContent).toBe("/client/dashboard");
    expect(sessionStorage.getItem("selected_mode")).toBe("client");
    expect(document.body.style.pointerEvents).not.toBe("none");
  });

  it("lets a venue client dismiss the chooser with Escape", async () => {
    await mount("/");
    expect(document.querySelector('[role="dialog"]')).toBeTruthy();
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.style.pointerEvents).not.toBe("none");
  });
});
