import { useEffect, useRef, useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";
import { trackGA4PageView } from "@/lib/ga4";
import { analyticsAllowed, subscribeAnalyticsConsent } from "@/lib/analytics-consent";

/** Fires a GA4 page_view on every SPA route change (no-op when GA4 is off). */
export function GA4RouteTracker(): null {
  const { pathname } = useLocation();
  const allowed = useSyncExternalStore(subscribeAnalyticsConsent, analyticsAllowed);
  const lastPath = useRef<string>();
  useEffect(() => {
    if (!allowed) {
      lastPath.current = undefined;
      return;
    }
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    trackGA4PageView(pathname, document.title);
  }, [allowed, pathname]);
  return null;
}
