import { afterEach, describe, expect, it } from "vitest";
import { getNotifications, saveNotifications, type AppNotification } from "@/lib/notifications";

const bookingNotification: AppNotification = {
  id: "booking-notification",
  type: "booking_confirmed",
  title: "Booking confirmed",
  body: "Your booking is ready.",
  timestamp: "2026-12-16T12:00:00.000Z",
  isRead: false,
};

afterEach(() => localStorage.clear());

describe("stored notifications", () => {
  it("starts empty on a fresh installation", () => {
    expect(getNotifications()).toEqual([]);
    expect(localStorage.length).toBe(0);
  });

  it("hides the legacy sample offer and preserves real notifications", () => {
    saveNotifications([
      { ...bookingNotification, id: "initial-promo", type: "promotional_offer" },
      bookingNotification,
    ]);

    expect(getNotifications()).toEqual([bookingNotification]);
  });
});
