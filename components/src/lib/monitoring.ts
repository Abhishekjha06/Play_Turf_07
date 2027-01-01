import { analyticsAllowed, subscribeAnalyticsConsent } from './analytics-consent';
import { scheduleIdleWork } from './performance';

type PostHog = typeof import('posthog-js').default;
let posthog: PostHog | undefined;
let startingPostHog: Promise<PostHog | undefined> | undefined;
let sentry: Promise<typeof import('@sentry/react') | undefined> | undefined;

export function initMonitoring() {
  void sentryReady();
}

export function sentryReady() {
  if (!import.meta.env.VITE_SENTRY_DSN) return Promise.resolve(undefined);
  sentry ??= scheduleIdleWork(() => {}).then(() => import('@sentry/react')).then(Sentry => {
    Sentry.init({ dsn: import.meta.env.VITE_SENTRY_DSN });
    return Sentry;
  }).catch(error => { console.error('Error monitoring initialization failed', error); return undefined; });
  return sentry;
}

export function posthogReady(): Promise<PostHog | undefined> {
  if (!import.meta.env.VITE_POSTHOG_KEY || !analyticsAllowed()) return Promise.resolve(undefined);
  if (posthog) return Promise.resolve(posthog);
  startingPostHog ??= scheduleIdleWork(() => {}).then(() => analyticsAllowed() ? import('posthog-js') : undefined).then(sdk => {
    if (!sdk || !analyticsAllowed()) return undefined;
    posthog = sdk.default;
    posthog.init(import.meta.env.VITE_POSTHOG_KEY, {
      api_host: import.meta.env.VITE_POSTHOG_HOST || 'https://app.posthog.com',
      persistence: 'memory',
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      disable_session_recording: true,
    });
    subscribeAnalyticsConsent(() => {
      if (analyticsAllowed()) posthog?.opt_in_capturing({ captureEventName: false });
      else posthog?.opt_out_capturing();
    });
    return posthog;
  }).catch(error => {
    console.error('Analytics initialization failed', error);
    return undefined;
  }).finally(() => { startingPostHog = undefined; });
  return startingPostHog;
}
