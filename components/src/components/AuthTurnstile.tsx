import { useEffect, useRef, useState } from "react";

type Widget = {
  render: (container: HTMLElement, options: {
    sitekey: string;
    callback: (token: string) => void;
    "expired-callback": () => void;
    "error-callback": () => void;
    theme: "dark";
    size: "flexible";
  }) => string;
  remove: (id: string) => void;
};

const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;
let script: Promise<Widget> | undefined;

function loadWidget() {
  const browser = window as Window & { turnstile?: Widget };
  if (browser.turnstile) return Promise.resolve(browser.turnstile);
  if (!script) {
    script = new Promise<Widget>((resolve, reject) => {
      const element = document.createElement("script");
      element.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      element.async = true;
      element.onload = () => browser.turnstile ? resolve(browser.turnstile) : reject();
      element.onerror = () => { element.remove(); reject(); };
      document.head.append(element);
    }).catch((error) => { script = undefined; throw error; });
  }
  return script;
}

export const turnstileConfigured = Boolean(siteKey);

export function AuthTurnstile({ onToken, onError }: {
  onToken: (value: string) => void;
  onError?: () => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let dispose: (() => void) | undefined;
    let cancelled = false;
    const fail = () => {
      if (cancelled) return;
      onToken("");
      setFailed(true);
      onError?.();
    };
    if (siteKey) {
      void loadWidget().then((widget) => {
        if (cancelled || !container.current) return;
        const id = widget.render(container.current, {
          sitekey: siteKey,
          callback: onToken,
          "expired-callback": () => onToken(""),
          "error-callback": fail,
          theme: "dark",
          size: "flexible",
        });
        dispose = () => widget.remove(id);
      }).catch(fail);
    }
    return () => { cancelled = true; dispose?.(); };
  }, [onToken, onError, attempt]);
  if (!siteKey) return null;
  return <>
    <div ref={container} className="max-w-full overflow-auto" />
    {failed && <button type="button" className="text-sm text-primary underline" onClick={() => {
      setFailed(false);
      setAttempt(value => value + 1);
    }}>Retry security check</button>}
  </>;
}

export function useAuthCaptcha() {
  const [token, setToken] = useState("");
  const [version, setVersion] = useState(0);
  return { token, setToken, version, required: turnstileConfigured, reset: () => { setToken(""); setVersion(value => value + 1); } };
}
