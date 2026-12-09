
import { withSupabase } from "npm:@supabase/server@1";

type Row = Record<string, any>;

const json = (body: unknown, status = 200) =>
  Response.json(body, { status });

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default {
  fetch: withSupabase({ auth: "secret:playturf_api_key_1" }, async (req, ctx) => {
    if (req.method !== "POST") {
      return json({ error: "POST required" }, 405);
    }

    const db = ctx.supabaseAdmin;

    const { data: jobs, error: claimError } = await db.rpc(
      "claim_slot_alert_jobs",
      {
        p_qty: 10,
        p_visibility_timeout_seconds: 120,
      }
    );

    if (claimError) {
      console.error("[slot-worker] Claim failed", claimError);
      return json({ error: "Could not claim queue jobs" }, 500);
    }

    const batch: Row[] = jobs ?? [];

    const stats = {
      claimed: batch.length,
      processed: 0,
      inAppUpserts: 0,
      pushJobsQueued: 0,
      pushDuplicates: 0,
      skipped: 0,
      failed: 0,
      deadLettered: 0,
    };

    // Your turfs operate in India, so use the Indian business date
    // when deciding whether a reminder has expired.
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    for (const job of batch) {
      const msgId = Number(job.msg_id);
      const payload = job.message as Row;
      const reminderId = String(payload?.reminder_id ?? "");

      try {
        if (!reminderId || !Number.isFinite(msgId)) {
          throw new Error("Invalid queue message");
        }

        const { data: reminder, error: reminderError } = await db
          .from("slot_reminders")
          .select(`
            id,
            user_id,
            turf_id,
            sport,
            reminder_date,
            start_time,
            status,
            push_enabled
          `)
          .eq("id", reminderId)
          .maybeSingle();

        if (reminderError) throw reminderError;

        // Reminder removed or no longer eligible.
        if (
          !reminder ||
          !["active", "notified"].includes(reminder.status)
        ) {
          const { error } = await db.rpc(
            "archive_slot_alert_job",
            { p_msg_id: msgId }
          );
          if (error) throw error;

          stats.skipped++;
          continue;
        }

        // Never notify someone about a slot whose date has passed.
        if (String(reminder.reminder_date) < today) {
          const { error } = await db.rpc(
            "archive_slot_alert_job",
            { p_msg_id: msgId }
          );
          if (error) throw error;

          console.log("[slot-worker] Expired reminder skipped", {
            reminder_id: reminderId,
            reminder_date: reminder.reminder_date,
          });

          stats.skipped++;
          continue;
        }

        const { data: turf, error: turfError } = await db
          .from("turfs")
          .select("name")
          .eq("new_id", reminder.turf_id)
          .maybeSingle();

        if (turfError) throw turfError;

        const turfName = turf?.name || "Your saved turf";
        const time = String(reminder.start_time).slice(0, 5);

        const title = "Slot available now!";
        const body =
          `${turfName} has a ${reminder.sport} slot available ` +
          `on ${reminder.reminder_date} at ${time}. Open PlayTurf to book it.`;

        // 1. Always create/update the in-app notification first.
        // reminder_id is UNIQUE, so retries do not duplicate alerts.
        const { data: notification, error: notificationError } =
          await db
            .from("slot_alert_notifications")
            .upsert(
              {
                user_id: reminder.user_id,
                reminder_id: String(reminder.id),
                turf_id: reminder.turf_id,
                sport: reminder.sport,
                reminder_date: reminder.reminder_date,
                start_time: time,
                title,
                body,
              },
              { onConflict: "reminder_id" }
            )
            .select("id")
            .single();

        if (notificationError) throw notificationError;

        stats.inAppUpserts++;

        // 2. Add browser push jobs only for eligible subscriptions.
        // No browser push is sent by this worker.
        if (reminder.push_enabled) {
          const { data: subscriptions, error: subscriptionsError } =
            await db
              .from("push_subscriptions")
              .select("id")
              .eq("user_id", reminder.user_id)
              .eq("is_active", true);

          if (subscriptionsError) throw subscriptionsError;

          for (const subscription of subscriptions ?? []) {
            const { data: pushResult, error: pushError } =
              await db.rpc("enqueue_slot_push_job", {
                p_reminder_id: String(reminder.id),
                p_subscription_id: subscription.id,
                p_payload: {
                  notification_id: notification.id,
                  title,
                  body,
                  url: "/",
                  sport: reminder.sport,
                  reminder_date: reminder.reminder_date,
                  start_time: time,
                },
              });

            if (pushError) throw pushError;

            if (pushResult?.queued) {
              stats.pushJobsQueued++;
            } else if (pushResult?.reason === "duplicate") {
              stats.pushDuplicates++;
            } else {
              console.log("[slot-worker] Push not queued", {
                reminder_id: reminderId,
                subscription_id: subscription.id,
                result: pushResult,
              });
            }
          }
        }

        // 3. Mark reminder as notified after in-app creation
        // and all eligible push jobs have been queued.
        if (reminder.status === "active") {
          const { error: updateError } = await db
            .from("slot_reminders")
            .update({
              status: "notified",
              notified_at: new Date().toISOString(),
            })
            .eq("id", reminderId)
            .eq("status", "active");

          if (updateError) throw updateError;
        }

        // 4. Archive only after all processing succeeds.
        const { error: archiveError } = await db.rpc(
          "archive_slot_alert_job",
          { p_msg_id: msgId }
        );

        if (archiveError) throw archiveError;

        stats.processed++;

        console.log("[slot-worker] Job processed", {
          message_id: msgId,
          reminder_id: reminderId,
        });
      } catch (error) {
        stats.failed++;

        const message = errorMessage(error);

        console.error("[slot-worker] Job failed", {
          message_id: msgId,
          reminder_id: reminderId,
          read_count: job.read_ct,
          error: message,
        });

        // After five unsuccessful reads, move the job to the DLQ.
        if (Number(job.read_ct) >= 5 && Number.isFinite(msgId)) {
          const { error: dlqError } = await db.rpc(
            "dead_letter_slot_alert_job",
            {
              p_msg_id: msgId,
              p_payload: payload ?? {},
              p_error: message,
            }
          );

          if (dlqError) {
            console.error("[slot-worker] DLQ failure", dlqError);
          } else {
            stats.deadLettered++;
          }
        }
      }
    }

    console.log("[slot-worker] Batch finished", stats);

    return json({ ok: true, ...stats });
  }),
};
