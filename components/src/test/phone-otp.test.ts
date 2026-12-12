import { beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeLoginPhone, phoneCodeError, sendPhoneCode, verifyPhoneCode } from "@/lib/phone-otp";

const auth = vi.hoisted(() => ({
  getUser: vi.fn(),
  signInWithOtp: vi.fn(),
  updateUser: vi.fn(),
  verifyOtp: vi.fn(),
}));
vi.mock("@/lib/supabase", () => ({
  getSupabase: async () => ({ auth }),
  withTimeout: <T,>(request: PromiseLike<T>) => request,
}));

const phone = "+919876543210";
const verified = { id: "player", phone: "919876543210", phone_confirmed_at: "2026-12-05T00:00:00Z" };

beforeEach(() => {
  vi.resetAllMocks();
  auth.signInWithOtp.mockResolvedValue({ error: null });
  auth.updateUser.mockResolvedValue({ error: null });
  auth.getUser.mockResolvedValue({ data: { user: { id: "player" } }, error: null });
  auth.verifyOtp.mockResolvedValue({ data: { user: verified, session: { access_token: "fixture" } }, error: null });
});

describe("PlayTurf SMS authentication", () => {
  it("normalizes Indian mobile numbers and permits explicit international numbers", () => {
    expect(normalizeLoginPhone("98765 43210")).toBe(phone);
    expect(normalizeLoginPhone("+91 (98765) 43210")).toBe(phone);
    expect(normalizeLoginPhone("+44 7700 900123")).toBe("+447700900123");
    expect(normalizeLoginPhone("9876abc543210")).toBeUndefined();
    expect(normalizeLoginPhone("+9198765")).toBeUndefined();
  });

  it("requests an SMS for an existing account without allowing signup", async () => {
    await sendPhoneCode(phone, "turnstile-fixture");
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      phone, options: { channel: "sms", shouldCreateUser: false, captchaToken: "turnstile-fixture" },
    });
    auth.signInWithOtp.mockResolvedValue({ error: { code: "user_not_found" } });
    await expect(sendPhoneCode(phone)).resolves.toBeUndefined();
  });

  it("requires a session and the verified phone from the SMS response", async () => {
    await expect(verifyPhoneCode(phone, "123456")).resolves.toEqual(verified);
    expect(auth.verifyOtp).toHaveBeenCalledWith({ phone, token: "123456", type: "sms" });
    auth.verifyOtp.mockResolvedValue({ data: { user: verified, session: null }, error: null });
    await expect(verifyPhoneCode(phone, "123456")).rejects.toThrow("Could not confirm");
  });

  it("links a phone to the current account using a phone-change code", async () => {
    await sendPhoneCode(phone, undefined, "player");
    expect(auth.updateUser).toHaveBeenCalledWith({ phone });
    await expect(verifyPhoneCode(phone, "123456", "player")).resolves.toEqual(verified);
    expect(auth.verifyOtp).toHaveBeenCalledWith({ phone, token: "123456", type: "phone_change" });
    await expect(sendPhoneCode(phone, undefined, "other-account")).rejects.toThrow("Sign in again");
    await expect(verifyPhoneCode(phone, "123456", "other-account")).rejects.toThrow("Sign in again");
    expect(auth.updateUser).toHaveBeenCalledTimes(1);
    expect(auth.verifyOtp).toHaveBeenCalledTimes(1);
  });

  it("reports delivery failures, expired codes and throttling without provider details", () => {
    expect(phoneCodeError({ code: "sms_send_failed", message: "internal provider details" }, false).message).toContain("SMS delivery");
    expect(phoneCodeError({ code: "otp_expired" }, true).message).toContain("expired");
    expect(phoneCodeError({ status: 429 }, true).rateLimited).toBe(true);
  });
});
