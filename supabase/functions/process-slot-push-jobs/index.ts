import { withSupabase } from "@supabase/server";
import {
  buildPushPayload,
  type PushSubscription,
  type VapidKeys,
} from "@block65/webcrypto-web-push";

type Row = Record<string, unknown>;
type ClaimedJob = {
  msg_id: number | string;
  read_ct: number;
  message: Row;
};

const MAX_ATTEMPTS = 5;
const BATCH_SIZE = 10;
const VISIBILITY_TIMEOUT_SECONDS = 120;

const json = (body: unknown, status = 200) =>
  Response.json(body, { status });

function stringValue(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value);
  return fallback;
}

function safeInternalPath(value: unknown): string {
  const candidate = stringValue(value, "/");

  // Do not allow absolute or protocol-relative URLs from queue data.
  if (!candidate.startsWith("/") || candidate.startsWith("//")) {
    return "/";
  }

  return candidate;
}

async function archiveJob(db: any, msgId: number | string): Promise<void> {
  const { data, error } = await db.rpc("archive_slot_push_job", {
    p_msg_id: msgId,
  });

  if (error) throw new Error(`Could not archive push job: ${error.message}`);
  if (data !== true) throw new Error("Push job was not archived");
}

async function moveToDeadLetter(
  db: any,
  job: ClaimedJob,
  reason: string,
): Promise<void> {
  const { data, error } = await db.rpc("dead_letter_slot_push_job", {
    p_msg_id: job.msg_id,
    p_message: job.message,
    p_error: reason.slice(0, 500),
  });

  if (error) {
    throw new Error(`Could not move push job to DLQ: ${error.message}`);
  }
  if (data === null || data === undefined) {
    throw new Error("Dead-letter function did not return a message ID");
  }
}

async function buildNotificationDetails(
  db: any,
  message: Row,
  reminderId: string,
  userId: string,
): Promise<{ title: string; body: string; url: string; notificationId: string }> {
  const { data: alert, error: alertError } = await db
    .from("slot_alert_notifications")
    .select("id, turf_id, sport, reminder_date, start_time, title, body")
    .eq("reminder_id", reminderId)
    .eq("user_id", userId)
    .maybeSingle();

  if (alertError) {
    throw new Error(`Could not load slot alert details: ${alertError.message}`);
  }

  let url = safeInternalPath(message.url);

  if (alert) {
    const { data: turf, error: turfError } = await db
      .from("turfs")
      .select("id")
      .eq("new_id", alert.turf_id)
      .maybeSingle();

    if (turfError) {
      throw new Error(`Could not map alert turf: ${turfError.message}`);
    }

    if (turf?.id !== null && turf?.id !== undefined) {
      const params = new URLSearchParams();
      params.set("sport", stringValue(alert.sport));
      params.set("date", stringValue(alert.reminder_date));
      params.set("time", stringValue(alert.start_time).slice(0, 5));
      params.set("alert", stringValue(alert.id));
      url = `/booking/new/${encodeURIComponent(String(turf.id))}?${params.toString()}`;
    }
  }

  return {
    title:
      stringValue(alert?.title) ||
      stringValue(message.title) ||
      "Slot available now!",
    body:
      stringValue(alert?.body) ||
      stringValue(message.body) ||
      "A slot you were watching may now be available. Open PlayTurf to check it.",
    url,
    notificationId:
      stringValue(alert?.id) || stringValue(message.notification_id),
  };
}

export default {
  fetch: withSupabase({ auth: "secret:playturf_api_key_1"}, async (req, ctx) => {
    if (req.method !== "POST") {
      return json({ error: "POST required" }, 405);
    }

    const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY")?.trim();
    const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY")?.trim();
    const vapidSubject = Deno.env.get("VAPID_SUBJECT")?.trim();

    if (!vapidPublicKey || !vapidPrivateKey || !vapidSubject) {
      console.error("[slot-push] One or more VAPID secrets are missing");
      return json({ error: "Push sender is not configured" }, 500);
    }

    const db = ctx.supabaseAdmin;
    const vapid: VapidKeys = {
      subject: vapidSubject,
      publicKey: vapidPublicKey,
      privateKey: vapidPrivateKey,
    };

    const { data: jobs, error: claimError } = await db.rpc(
      "claim_slot_push_jobs",
      {
        p_qty: BATCH_SIZE,
        p_visibility_timeout_seconds: VISIBILITY_TIMEOUT_SECONDS,
      },
    );

    if (claimError) {
      console.error("[slot-push] Queue claim failed", claimError);
      return json({ error: "Could not claim push jobs" }, 500);
    }

    const stats = {
      claimed: (jobs ?? []).length,
      sent: 0,
      skipped: 0,
      expired: 0,
      retried: 0,
      deadLettered: 0,
    };

    for (const rawJob of (jobs ?? []) as ClaimedJob[]) {
      const job = rawJob;
      const message = job.message ?? {};
      const reminderId = stringValue(message.reminder_id);
      const subscriptionId = stringValue(message.subscription_id);
      const attempts = Number(job.read_ct) || 1;

      try {
        if (!reminderId || !subscriptionId) {
          throw new Error("Push job is missing reminder_id or subscription_id");
        }

        const { data: subscriptionRow, error: subscriptionError } = await db
          .from("push_subscriptions")
          .select("id, user_id, endpoint, p256dh, auth, is_active")
          .eq("id", subscriptionId)
          .maybeSingle();

        if (subscriptionError) {
          throw new Error(`Subscription lookup failed: ${subscriptionError.message}`);
        }

        if (!subscriptionRow || subscriptionRow.is_active !== true) {
          await archiveJob(db, job.msg_id);
          stats.skipped += 1;
          continue;
        }

        const details = await buildNotificationDetails(
          db,
          message,
          reminderId,
          String(subscriptionRow.user_id),
        );

        const pushSubscription: PushSubscription = {
          endpoint: String(subscriptionRow.endpoint),
          expirationTime: null,
          keys: {
            p256dh: String(subscriptionRow.p256dh),
            auth: String(subscriptionRow.auth),
          },
        };

        const payload = await buildPushPayload(
          {
            data: {
              title: details.title,
              body: details.body,
              url: details.url,
              tag: `playturf-${reminderId}`,
              reminderId,
              notificationId: details.notificationId,
            },
            options: {
              ttl: 60,
              urgency: "high",
            },
          },
          pushSubscription,
          vapid,
        );

        const pushResponse = await fetch(pushSubscription.endpoint, payload);

        if (pushResponse.status === 404 || pushResponse.status === 410) {
          const { error: deactivateError } = await db
            .from("push_subscriptions")
            .update({
              is_active: false,
              updated_at: new Date().toISOString(),
            })
            .eq("id", subscriptionId);

          if (deactivateError) {
            throw new Error(
              `Subscription expired but could not be deactivated: ${deactivateError.message}`,
            );
          }

          await archiveJob(db, job.msg_id);
          stats.expired += 1;
          continue;
        }

        if (!pushResponse.ok) {
          const responseText = (await pushResponse.text()).slice(0, 300);
          throw new Error(
            `Push service returned HTTP ${pushResponse.status}: ${responseText}`,
          );
        }

        await archiveJob(db, job.msg_id);
        stats.sent += 1;
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        console.error("[slot-push] Job failed", {
          msg_id: job.msg_id,
          read_ct: attempts,
          reason,
        });

        if (attempts >= MAX_ATTEMPTS) {
          try {
            await moveToDeadLetter(db, job, reason);
            stats.deadLettered += 1;
          } catch (dlqError) {
            console.error("[slot-push] Dead-letter operation failed", dlqError);
            // Leave the message unarchived. PGMQ makes it visible again
            // after the visibility timeout, allowing another attempt.
            stats.retried += 1;
          }
        } else {
          // Leave the message unarchived so PGMQ retries it after visibility timeout.
          stats.retried += 1;
        }
      }
    }

    console.log("[slot-push] Batch completed", stats);
    return json({ ok: true, ...stats });
  }),
};
