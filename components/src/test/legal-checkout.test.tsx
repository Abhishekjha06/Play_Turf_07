import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { BookingConfirmPay } from "@/booking/BookingConfirmPay";
import { bookingPolicy, cancellationTimeRemaining, cancellationWindowMs } from "@/lib/booking-policy.shared.mjs";
import { legalPages } from "@/lib/legal-content.shared.mjs";
import { cancelBooking, myBookings, payMock } from "@/lib/api/bookings";
import { gameParticipationStatus } from "@/types/openGames";

const { table, rpc, notify, getUser } = vi.hoisted(() => ({
  table: vi.fn(), rpc: vi.fn(), notify: vi.fn(), getUser: vi.fn(),
}));
vi.mock("@/lib/supabase", () => ({
  getSupabase: async () => ({ from: table, rpc, auth: { getUser } }),
  withTimeout: (request: PromiseLike<unknown>) => request,
}));
vi.mock("@/lib/notifications", () => ({ addNotification: notify }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("my bookings", () => {
  it("loads records only for the current account", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "current-account" } }, error: null });
    const booking = { id: "booking-1", user_id: "current-account" };
    const order = vi.fn().mockResolvedValue({ data: [booking], error: null });
    const eq = vi.fn().mockReturnValue({ order });
    table.mockReturnValue({ select: () => ({ eq }) });

    await expect(myBookings("current-account")).resolves.toEqual([booking]);
    expect(eq).toHaveBeenCalledWith("user_id", "current-account");
  });

  it("rejects a request for the previous account after a session switch", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "new-account" } }, error: null });
    table.mockClear();

    await expect(myBookings("old-account")).rejects.toThrow("Your sign-in session has changed.");
    expect(table).not.toHaveBeenCalled();
  });
});

describe("booking disclosures and acceptance", () => {
  it("requires affirmative acceptance and displays the demo payable amount", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const pay = vi.fn().mockResolvedValue(undefined);
    try {
      await act(async () => root.render(<BookingConfirmPay
        turf={{ name: "Test turf", city: "Mumbai" }}
        booking={{ id: "booking-test", date: "2026-12-20", start_time: "17:00", end_time: "18:00", amount: 800 }}
        cricket={{}}
        total={800}
        pay={pay}
        requiresTeams={false}
      />));
      const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
      const confirm = container.querySelector<HTMLButtonElement>("button")!;
      expect(checkbox.checked).toBe(false);
      expect(confirm.disabled).toBe(true);
      expect(container.textContent).toContain("TOTAL PAYABLE ONLINERs 0");
      expect(container.textContent).toContain("Rs 800");
      for (const path of ["/terms", "/privacy-policy", "/cancellation-policy", "/refund-policy"]) {
        expect(container.querySelector(`a[href="${path}"]`)).toBeTruthy();
      }
      await act(async () => confirm.click());
      expect(pay).not.toHaveBeenCalled();
      await act(async () => checkbox.click());
      expect(confirm.disabled).toBe(false);
      await act(async () => { confirm.click(); confirm.click(); });
      expect(pay).toHaveBeenCalledOnce();
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it("uses reservation creation for the cancellation deadline and publishes the same rules", () => {
    const created = "2026-12-15T12:00:00.000Z";
    const deadline = Date.parse(created) + cancellationWindowMs;
    expect(cancellationTimeRemaining(created, deadline - 1)).toBe(1);
    expect(cancellationTimeRemaining(created, deadline)).toBe(0);
    expect(cancellationTimeRemaining(created, deadline + 1)).toBe(-1);
    const cancellation = legalPages["/cancellation-policy"].sections[0].body[0];
    expect(cancellation).toContain(`${bookingPolicy.selfServiceCancellationMinutes} minutes from when the reservation was created`);
    expect(legalPages["/refund-policy"].sections[0].body[0]).toContain(bookingPolicy.paymentNotice);
  });

  it("rejects expired self-service cancellation before updating linked rows", async () => {
    const created_at = new Date(Date.now() - cancellationWindowMs - 1000).toISOString();
    const single = vi.fn().mockResolvedValue({ data: { status: "confirmed", created_at, payment_id: "demo_booking-test" } });
    const eq = vi.fn().mockReturnValue({ single });
    const update = vi.fn();
    table.mockReturnValue({ select: () => ({ eq }), update });

    await expect(cancelBooking("booking-test")).rejects.toThrow("self-service cancellation window has ended");
    expect(eq).toHaveBeenCalledWith("id", "booking-test");
    expect(update).not.toHaveBeenCalled();
  });

  it("keeps consecutive-hour demo confirmation on the booking RPC", async () => {
    const booking = { id: "booking-test", status: "confirmed", payment_id: "demo_booking-test" };
    rpc.mockResolvedValue({ data: booking, error: null });

    await expect(payMock("booking-test", 2)).resolves.toEqual(booking);
    expect(rpc).toHaveBeenCalledWith("confirm_demo_booking", { p_booking_id: "booking-test", p_expected_hours: 2 });
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ type: "booking_confirmed", booking_id: booking.id }));
  });

  it("uses membership status for game participation and supports legacy records", () => {
    const player = { name: "Test player", avatar: "" };
    expect(gameParticipationStatus({ ...player, status: "joined", payment_status: "pending" })).toBe("joined");
    expect(gameParticipationStatus({ ...player, status: "pending", payment_status: "pending" })).toBe("requested");
    expect(gameParticipationStatus({ ...player, status: "approved", payment_status: "pending" })).toBe("approved");
    expect(gameParticipationStatus({ ...player, status: "cancelled", payment_status: "paid" })).toBe("inactive");
    expect(gameParticipationStatus({ ...player, payment_status: "paid" })).toBe("joined");
  });
});
