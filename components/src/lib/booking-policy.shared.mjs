import policy from "../data/booking-policy.json" with { type: "json" };

export const bookingPolicy = policy;
export const cancellationWindowMs = policy.selfServiceCancellationMinutes * 60_000;
export const bookingCancellationNotice = `You can cancel a pending reservation from My Bookings. For a confirmed turf booking, the self-service window runs for ${policy.selfServiceCancellationMinutes} minutes from when the reservation was created. If self-service is unavailable, or the venue cannot honour the booking, contact PlayTurf support. This window does not limit statutory remedies.`;

/** Remaining self-service time in the browser. The reservation starts the clock. */
export function cancellationTimeRemaining(createdAt, now = Date.now()) {
  return new Date(createdAt).getTime() + cancellationWindowMs - now;
}
