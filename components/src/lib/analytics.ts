import { monitoringReady } from './monitoring';

export const trackEvent = (eventName: string, properties?: Record<string, any>) => {
  void monitoringReady().then(({ posthog }) => posthog?.capture(eventName, properties));
};

export const identifyUser = (userId: string, properties?: Record<string, any>) => {
  void monitoringReady().then(({ posthog, sentry }) => {
    posthog?.identify(userId, properties);
    sentry?.setUser({ id: userId, ...properties });
  });
};

export const resetAnalyticsUser = () => {
  void monitoringReady().then(({ posthog, sentry }) => { posthog?.reset(); sentry?.setUser(null); });
};

export const logError = (error: unknown, context?: Record<string, any>) => {
  console.error(error, context);
  void monitoringReady().then(({ sentry }) => sentry?.captureException(error, { extra: context }));
};
