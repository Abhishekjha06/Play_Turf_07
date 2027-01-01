import { analyticsAllowed } from './analytics-consent';
import { posthogReady, sentryReady } from './monitoring';

export const trackEvent = (eventName: string, properties?: Record<string, any>) => {
  void posthogReady().then(posthog => { if (analyticsAllowed()) posthog?.capture(eventName, properties); });
};

export const identifyUser = (userId: string) => {
  void posthogReady().then(posthog => { if (analyticsAllowed()) posthog?.identify(userId); });
  void sentryReady().then(sentry => sentry?.setUser({ id: userId }));
};

export const resetAnalyticsUser = () => {
  void posthogReady().then(posthog => posthog?.reset());
  void sentryReady().then(sentry => sentry?.setUser(null));
};

export const logError = (error: unknown, context?: Record<string, any>) => {
  console.error(error, context);
  void sentryReady().then(sentry => sentry?.captureException(error, { extra: context }));
};
