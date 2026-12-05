import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Login from "@/pages/Login";

vi.mock("@/lib/analytics", () => ({ identifyUser: vi.fn(), trackEvent: vi.fn() }));
vi.mock("@/hooks/use-seo", () => ({ useSeo: vi.fn() }));
vi.mock("@/lib/email-otp", async importOriginal => {
  const actual = await importOriginal<typeof import("@/lib/email-otp")>();
  return { ...actual, emailOtpEnabled: false };
});

let node: HTMLDivElement;
let root: Root;
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function CurrentLocation() {
  const { state } = useLocation();
  return <output>{state?.from}</output>;
}

function render(path: string, from = "/bookings") {
  const { pathname, search } = new URL(path, window.location.origin);
  act(() => root.render(
    <MemoryRouter initialEntries={[{ pathname, search, state: { from } }]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <CurrentLocation />
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/login/password" element={<Login method="password" />} />
        <Route path="/auth/phone/login" element={<Login method="phone" />} />
        <Route path="/auth/email/login" element={<Login />} />
      </Routes>
    </MemoryRouter>,
  ));
}

function methodLink(label: string) {
  return Array.from(node.querySelectorAll<HTMLAnchorElement>('nav[aria-label="Sign-in method"] a'))
    .find(anchor => anchor.textContent?.trim() === label)!;
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addListener() {}, removeListener() {} }));
  node = document.createElement("div");
  document.body.append(node);
  root = createRoot(node);
});

afterEach(() => {
  act(() => root.unmount());
  node.remove();
  vi.unstubAllGlobals();
});

describe("web sign-in options", () => {
  it("starts with an email code and no password even with standalone email registration disabled", () => {
    render("/login");
    expect(methodLink("Email address").getAttribute("aria-current")).toBe("true");
    expect(methodLink("Phone number").getAttribute("href")).toBe("/auth/phone/login");
    expect(node.querySelector("input[type=email]")).not.toBeNull();
    expect(node.querySelector("input[type=password]")).toBeNull();
    expect(node.textContent).toContain("Continue with Google");
    expect(node.textContent).toContain("Send code");
  });

  it("shows email and Google on a direct phone sign-in link and keeps the return destination", async () => {
    render("/auth/phone/login?next=%2Fadmin%2Fbookings");
    expect(node.querySelector("input[type=tel]")).not.toBeNull();
    expect(node.textContent).toContain("Continue with Google");
    expect(methodLink("Phone number").getAttribute("aria-current")).toBe("true");
    const email = methodLink("Email address");
    expect(email.getAttribute("href")).toBe("/login?next=%2Fadmin%2Fbookings");
    await act(async () => email.click());
    expect(node.textContent).toContain("Admin sign in");
    expect(node.querySelector("input[type=email]")).not.toBeNull();
    expect(node.querySelector("output")?.textContent).toBe("/bookings");
  });

  it("offers the password form as a separate choice from the email-code step", async () => {
    render("/auth/email/login");
    expect(node.textContent).toContain("Sign in with an email code");
    expect(node.textContent).toContain("Continue with Google");
    expect(methodLink("Phone number").getAttribute("href")).toBe("/auth/phone/login");
    const password = node.querySelector<HTMLAnchorElement>('a[href="/login/password"]')!;
    await act(async () => password.click());
    expect(node.querySelector("input[type=password]")).not.toBeNull();
  });
});
