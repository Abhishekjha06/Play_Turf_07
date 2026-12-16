export type NotificationType =
  | "booking_confirmed"
  | "booking_cancelled"
  | "booking_reminder"
  | "slot_available"
  | "promotional_offer"
  | "discount_coupon"
  | "tournament_announcement"
  | "new_turf_launch"
  | "maintenance_notice"
  | "system_announcement"
  | "feature_update"
  | "offer"; // Legacy compat

export type NotificationCategory =
  | "Bookings"
  | "Refunds"
  | "Offers"
  | "Announcements"
  | "Tournaments"
  | "System Updates";

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  timestamp: string;
  isRead: boolean;
  booking_id?: string;
  bannerImage?: string;
  deepLink?: string;
  expiryDate?: string;
  targetAudience?: string; // "All Users", "Selected Users", "User Segments"
  source?: "local" | "slot_alert";//for available slots
  sourceId?: string;//for available slots
  sport?: string;//for available slots
  reminderDate?: string;//for available slots
  startTime?: string;//for available slots
  turfDbId?: number; // Database turf ID carried by slot alerts.
}

export function getCategoryForType(type: NotificationType): NotificationCategory {
  switch (type) {
    case "booking_confirmed":
    case "booking_reminder":
      return "Bookings";
    case "booking_cancelled":
      return "Refunds";
    case "promotional_offer":
    case "discount_coupon":
    case "offer":
      return "Offers";
    case "new_turf_launch":
    case "system_announcement":
      return "Announcements";
    case "tournament_announcement":
      return "Tournaments";
    case "maintenance_notice":
    case "feature_update":
      return "System Updates";
    
    case "slot_available":
      return "Bookings";

    default:
      return "Announcements";
  }
}

const STORAGE_KEY = "play_turf_notifications";

export function getNotifications(): AppNotification[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];

    const notifications = JSON.parse(raw) as AppNotification[];
    // Ignore the sample offer saved by older versions.
    return notifications.filter(notification => notification.id !== "initial-promo");
  } catch {
    return [];
  }
}

export function saveNotifications(list: AppNotification[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    window.dispatchEvent(new Event("notifications_updated"));
  } catch (e) {
    console.error("Failed to save notifications", e);
  }
}

export function addNotification(notification: Omit<AppNotification, "id" | "timestamp" | "isRead">) {
  const list = getNotifications();
  const newNotif: AppNotification = {
    ...notification,
    id: `notif_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
    timestamp: new Date().toISOString(),
    isRead: false,
  };
  list.unshift(newNotif);
  saveNotifications(list);
  
  // Trigger blink animation event
  window.dispatchEvent(new CustomEvent("notification_blink", { detail: newNotif }));
}

export function markAllAsRead() {
  const list = getNotifications();
  const updated = list.map(n => ({ ...n, isRead: true }));
  saveNotifications(updated);
}

export function clearNotifications() {
  saveNotifications([]);
}
