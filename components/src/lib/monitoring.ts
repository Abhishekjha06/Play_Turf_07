type Monitoring = { sentry?: typeof import('@sentry/react'); posthog?: typeof import('posthog-js').default };
let ready: Promise<Monitoring> | undefined;
export function monitoringReady(): Promise<Monitoring> {
  ready ??= initialize().catch(error => { console.error('Monitoring initialization failed', error); return {}; });
  return ready;
}
export function initMonitoring() { void monitoringReady(); }

async function initialize(): Promise<Monitoring> {
  const result: Monitoring = {};
  if (import.meta.env.VITE_SENTRY_DSN) {
    const Sentry = await import('@sentry/react');
    result.sentry = Sentry;
    Sentry.init({
      dsn: import.meta.env.VITE_SENTRY_DSN,
      integrations: [
        Sentry.browserTracingIntegration(),
        Sentry.replayIntegration(),
      ],
      tracesSampleRate: 1.0,
      replaysSessionSampleRate: 0.1,
      replaysOnErrorSampleRate: 1.0,
    });
  }

  if (import.meta.env.VITE_POSTHOG_KEY) {
    const { default: posthog } = await import('posthog-js');
    result.posthog = posthog;
    posthog.init(import.meta.env.VITE_POSTHOG_KEY, {
      api_host: import.meta.env.VITE_POSTHOG_HOST || 'https://app.posthog.com',
      cross_subdomain_cookie: false,
      secure_cookie: window.location.protocol === "https:",
      disable_session_recording: false,
      session_recording: {
        maskAllInputs: true,
      },
      loaded: (posthog) => {
        // In actual beta testing we want capturing, so don't opt out unconditionally in DEV
        // if (import.meta.env.DEV) posthog.opt_out_capturing();
      },
    });
  }
  return result;
}
