import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { OtpInput } from "@/components/OtpInput";
import { safeAuthReturn } from "@/lib/email-otp";

function CodeField() {
  const [value, setValue] = useState(Array<string>(6).fill(""));
  return <OtpInput value={value} onChange={setValue} />;
}

const nodes: (() => void)[] = [];
afterEach(() => nodes.splice(0).forEach(dispose => dispose()));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function renderCode() {
  const node = document.createElement("div");
  document.body.append(node);
  const root = createRoot(node);
  act(() => root.render(<CodeField />));
  nodes.push(() => { act(() => root.unmount()); node.remove(); });
  return Array.from(node.querySelectorAll("input"));
}

function change(input: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("email code form", () => {
  it("fills all six boxes on paste and handles backspace navigation", () => {
    const boxes = renderCode();
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.assign(paste, { clipboardData: { getData: () => "12 34 56" } });
    act(() => { boxes[0].dispatchEvent(paste); });
    expect(boxes.map(box => box.value).join("")).toBe("123456");
    expect(document.activeElement).toBe(boxes[5]);
    change(boxes[5], "");
    act(() => { boxes[5].dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true })); });
    expect(document.activeElement).toBe(boxes[4]);
    expect(boxes[4].value).toBe("");
  });

  it("accepts whole-code autofill and discards nonnumeric input", () => {
    const boxes = renderCode();
    change(boxes[0], "123456");
    expect(boxes.map(box => box.value).join("")).toBe("123456");
    change(boxes[1], "word");
    expect(boxes[1].value).toBe("");
  });
});

describe("safe authentication returns", () => {
  const origin = "https://play-turf.in";
  it("preserves a same-origin booking path, query and anchor", () => {
    expect(safeAuthReturn("/bookings?date=today#slots", origin)).toBe("/bookings?date=today#slots");
  });

  it.each(["//another.test/login", "/account/..//another.test", "/\\another.test", "https://another.test", "/auth/../auth/reset-password", "/signup/", "/\tanother.test", "/admin/bookings", "/client/dashboard", "/%61dmin"])(
    "rejects unsafe or recursive destination %s", value => expect(safeAuthReturn(value, origin)).toBe("/"),
  );
});
