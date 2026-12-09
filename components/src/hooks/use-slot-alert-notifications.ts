
import { useCallback, useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import type { AppNotification } from "@/lib/notifications";

interface SlotAlertRow {
  id: string;
  user_id: string;
  reminder_id: string | null;
  turf_id: number;
  sport: string;
  reminder_date: string;
  start_time: string;
  title: string;
  body: string;
  is_read: boolean;
  created_at: string;
}

export interface SlotAlertNotification extends AppNotification {
  source: "slot_alert";
  sourceId: string;
  turfDbId: number;
}

const SELECT_COLUMNS =
  "id,user_id,reminder_id,turf_id,sport,reminder_date,start_time,title,body,is_read,created_at";

function mapSlotAlert(row: SlotAlertRow): SlotAlertNotification {
  return {
    id: `slot-alert-${row.id}`,
    source: "slot_alert",
    sourceId: row.id,
    type: "slot_available",
    title: row.title || "A slot is now available!",
    body: row.body || "A slot matching your reminder is available.",
    timestamp: row.created_at,
    isRead: row.is_read,
    sport: row.sport,
    reminderDate: row.reminder_date,
    startTime: row.start_time,
    turfDbId: Number(row.turf_id),
  };
}

function sortNewestFirst(
  items: SlotAlertNotification[]
): SlotAlertNotification[] {
  return [...items].sort(
    (a, b) =>
      new Date(b.timestamp).getTime() -
      new Date(a.timestamp).getTime()
  );
}

export function useSlotAlertNotifications(userId?: string) {
  const [notifications, setNotifications] = useState<
    SlotAlertNotification[]
  >([]);

  // Initial load + real-time INSERT listener
  useEffect(() => {
    if (!userId) {
      setNotifications([]);
      return;
    }

    let active = true;
    let supabaseClient: Awaited<ReturnType<typeof getSupabase>> | null = null;
    let channel: any = null;

    const acceptRealtimeRow = (row: SlotAlertRow) => {
      if (!active || !row?.id) return;

      const mapped = mapSlotAlert(row);

      setNotifications((current) => {
        // Avoid duplicates from the initial query and realtime events.
        if (current.some((item) => item.sourceId === mapped.sourceId)) {
          return current;
        }

        return sortNewestFirst([mapped, ...current]).slice(0, 50);
      });

      // Reuse the existing notification bell animation.
      window.dispatchEvent(
        new CustomEvent("notification_blink", { detail: mapped })
      );
    };

    const loadAndSubscribe = async () => {
      try {
        const supabase = await getSupabase();

        if (!active) return;

        supabaseClient = supabase;

        // Subscribe before fetching so a newly inserted alert
        // cannot be missed while the initial query is running.
        channel = supabase
          .channel(`slot-alert-notifications-${userId}`)
          .on(
            "postgres_changes" as any,
            {
              event: "INSERT",
              schema: "public",
              table: "slot_alert_notifications",
              filter: `user_id=eq.${userId}`,
            },
            (payload: any) => {
              acceptRealtimeRow(payload.new as SlotAlertRow);
            }
          )
          .subscribe((status: string) => {
            if (
              status === "CHANNEL_ERROR" ||
              status === "TIMED_OUT"
            ) {
              console.warn(
                "Slot alert realtime subscription status:",
                status
              );
            }
          });

        // Fetch the user's existing slot alerts.
        const { data, error } = await supabase
          .from("slot_alert_notifications")
          .select(SELECT_COLUMNS)
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(50);
           console.log("SLOT ALERT DEBUG:", {
            userId,
            data,
            error,
            });

        if (error) throw error;
        if (!active) return;

        const fetched = (data ?? []).map((row: any) =>
          mapSlotAlert(row as SlotAlertRow)
        );

        setNotifications((current) => {
          const byId = new Map<string, SlotAlertNotification>();

          fetched.forEach((item) => {
            byId.set(item.sourceId, item);
          });

          // Keep any realtime event received while the query was running.
          current.forEach((item) => {
            byId.set(item.sourceId, item);
          });

          return sortNewestFirst(Array.from(byId.values())).slice(0, 50);
        });
      } catch (error) {
        console.error("Failed to load slot alert notifications:", error);
      }
    };

    void loadAndSubscribe();

    return () => {
      active = false;

      if (channel && supabaseClient) {
        void supabaseClient.removeChannel(channel);
      }
    };
  }, [userId]);

  // Mark one database notification as read.
  const markAsRead = useCallback(
    async (notificationId: string) => {
      if (!userId) return;

      try {
        const supabase = await getSupabase();

        const { error } = await supabase
          .from("slot_alert_notifications")
          .update({ is_read: true })
          .eq("id", notificationId)
          .eq("user_id", userId);

        if (error) throw error;

        setNotifications((current) =>
          current.map((item) =>
            item.sourceId === notificationId
              ? { ...item, isRead: true }
              : item
          )
        );
      } catch (error) {
        console.error("Failed to mark slot alert as read:", error);
      }
    },
    [userId]
  );

  // Mark all database notifications as read.
  const markAllAsRead = useCallback(async () => {
    if (!userId) return;

    try {
      const supabase = await getSupabase();

      const { error } = await supabase
        .from("slot_alert_notifications")
        .update({ is_read: true })
        .eq("user_id", userId)
        .eq("is_read", false);

      if (error) throw error;

      setNotifications((current) =>
        current.map((item) => ({ ...item, isRead: true }))
      );
    } catch (error) {
      console.error("Failed to mark all slot alerts as read:", error);
    }
  }, [userId]);

  return {
    notifications,
    markAsRead,
    markAllAsRead,
  };
}
