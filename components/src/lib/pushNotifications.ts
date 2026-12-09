
import { getSupabase } from "@/lib/supabase";

function base64UrlToArrayBuffer(value: string): ArrayBuffer {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding)
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const raw = window.atob(base64);
  const bytes = Uint8Array.from(raw, (char) => char.charCodeAt(0));

  return bytes.buffer as ArrayBuffer;
}

/**
 * Requests permission, registers the browser's push subscription,
 * and saves it for the authenticated Supabase user.
 */
export async function enablePushNotifications(): Promise<void> {
  if (!("Notification" in window)) {
    throw new Error("This browser does not support notifications.");
  }

  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    throw new Error("This browser does not support browser push.");
  }

  const vapidPublicKey =
    import.meta.env.VITE_VAPID_PUBLIC_KEY?.trim();

  if (!vapidPublicKey) {
    throw new Error("VITE_VAPID_PUBLIC_KEY is missing from your environment.");
  }

  // Request permission directly from the user's button click.
  let permission = Notification.permission;

  if (permission === "default") {
    permission = await Notification.requestPermission();
  }

  if (permission !== "granted") {
    throw new Error(
      "Notifications are not enabled. Allow them in your browser settings."
    );
  }

  // Reuse PlayTurf's existing Supabase client.
  const supabase = await getSupabase();

  // Use the actual authenticated Supabase Auth user ID.
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error("Please sign in before enabling notifications.");
  }

  // Wait for the existing PWA service worker to become active.
  const registration = await navigator.serviceWorker.ready;

  let subscription =
    await registration.pushManager.getSubscription();

  const createdHere = !subscription;

  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToArrayBuffer(vapidPublicKey),
    });
  }

  const subscriptionJSON = subscription.toJSON();
  const p256dh = subscriptionJSON.keys?.p256dh;
  const auth = subscriptionJSON.keys?.auth;

  if (!p256dh || !auth) {
    if (createdHere) {
      await subscription.unsubscribe();
    }

    throw new Error("The browser did not return the required push keys.");
  }

  const { error: saveError } = await supabase
    .from("push_subscriptions")
    .upsert(
      {
        user_id: user.id,
        endpoint: subscription.endpoint,
        p256dh,
        auth,
        user_agent: navigator.userAgent,
        is_active: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "endpoint" }
    );

  if (saveError) {
    // Avoid leaving a newly created subscription unregistered in the DB.
    if (createdHere) {
      await subscription.unsubscribe();
    }

    throw new Error(
      `Could not save the push subscription: ${saveError.message}`
    );
  }
}


/**
 * Checks whether push notifications are fully enabled
 * for the current browser and authenticated user.
 */
export async function isPushNotificationsEnabled(): Promise<boolean> {
  try {
    if (
      typeof window === "undefined" ||
      !("Notification" in window) ||
      Notification.permission !== "granted"
    ) {
      return false;
    }

    if (
      !("serviceWorker" in navigator) ||
      !("PushManager" in window)
    ) {
      return false;
    }

    const supabase = await getSupabase();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return false;
    }

    // Get the Service Worker registered for this page.
    const registration =
      await navigator.serviceWorker.getRegistration();

    if (!registration?.active) {
      return false;
    }

    // Check this browser's actual subscription.
    const subscription =
      await registration.pushManager.getSubscription();

    if (!subscription) {
      return false;
    }

    // Confirm the same endpoint is active in Supabase.
    const { data, error } = await supabase
      .from("push_subscriptions")
      .select("id")
      .eq("user_id", user.id)
      .eq("endpoint", subscription.endpoint)
      .eq("is_active", true)
      .maybeSingle();

    if (error) {
      console.warn("Push subscription check failed:", error);
      return false;
    }

    return !!data;
  } catch (error) {
    console.warn("Could not verify push notification status:", error);
    return false;
  }
}