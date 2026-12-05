import { useEffect, useState } from "react";
import { emailOtpEndpoint } from "@/lib/email-otp";
import { getSupabase } from "@/lib/supabase";

const rows = [
  ["otp_requests", "OTP requests"],
  ["successful_verifications", "Successful verifications"],
  ["failed_verifications", "Failed verifications"],
  ["rate_limited", "Rate-limited requests"],
  ["captcha_failures", "CAPTCHA failures"],
  ["lockouts", "Temporary lockouts"],
  ["send_rejections", "Auth send rejections"],
  ["registrations", "New verified accounts"],
  ["delivery_failures", "Email delivery failures"],
  ["welcome_failed", "Welcome jobs failed"],
  ["bounces", "Email bounces"],
] as const;

type Metrics = { counters: Record<string, number> | null; database: Record<string, number>; health: boolean };

export default function EmailAuthMetrics() {
  const [result, setResult] = useState<Metrics>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const supabase = await getSupabase();
      const { data } = await supabase.auth.getSession();
      if (!data.session) throw new Error();
      const response = await fetch(emailOtpEndpoint, {
        method: "POST",
        headers: { Authorization: "Bearer " + data.session.access_token, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "metrics" }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(response.status === 403 ? "reauth" : "unavailable");
      setResult(await response.json());
    })().catch((reason: Error) => {
      if (!controller.signal.aborted) setError(reason.message === "reauth"
        ? "Sign in with MFA as a Super Admin to see authentication metrics."
        : "Email authentication metrics are unavailable.");
    });
    return () => controller.abort();
  }, []);
  if (error) return <p className="text-sm" role="alert">{error}</p>;
  if (!result) return <p className="text-sm" role="status">Loading email authentication metrics…</p>;
  const values = { ...result.counters, ...result.database };
  const verified = values.successful_verifications ?? 0;
  const attempts = verified + (values.failed_verifications ?? 0);
  return <section className="space-y-4 rounded-2xl border border-white/10 p-4">
    <h2 className="text-lg font-bold">Email authentication today (UTC)</h2>
    <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
      {rows.map(([key, label]) => <div key={key}><dt>{label}</dt><dd className="font-semibold">{values[key] ?? 0}</dd></div>)}
      <div><dt>Verification success rate</dt><dd>{attempts ? `${Math.round(100 * verified / attempts)}%` : "—"}</dd></div>
      <div><dt>Supabase Auth health</dt><dd>{result.health ? "Reachable" : "Unavailable"}</dd></div>
    </dl>
  </section>;
}
