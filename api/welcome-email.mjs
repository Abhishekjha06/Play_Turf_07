import { readFile } from "node:fs/promises";
import { readBody, serviceDb, verifyQStash } from "../server/email-webhooks.mjs";

export const config = { api: { bodyParser: false } };

export default async function welcomeEmail(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).end();
  const env = process.env;
  if (!env.APP_URL || !env.RESEND_API_KEY || !env.AUTH_FROM_EMAIL || !env.SUPABASE_SERVICE_ROLE_KEY ||
      !env.VITE_SUPABASE_URL || !env.QSTASH_CURRENT_SIGNING_KEY || !env.QSTASH_NEXT_SIGNING_KEY) return res.status(503).end();
  try {
    const body = await readBody(req);
    const url = new URL("/api/welcome-email", env.APP_URL).href;
    if (!verifyQStash(req.headers["upstash-signature"], body, url, [
      env.QSTASH_CURRENT_SIGNING_KEY, env.QSTASH_NEXT_SIGNING_KEY,
    ])) return res.status(401).end();

    const html = await readFile(new URL("../supabase/templates/welcome.html", import.meta.url), "utf8");
    const claim = await serviceDb("rpc/claim_welcome_emails", "POST", {});
    if (!claim.ok) throw new Error("Outbox unavailable");
    const jobs = await claim.json();
    // Sequential requests avoid a provider burst when one schedule drains a batch.
    for (const job of jobs) {
      let delivery;
      try {
        delivery = await fetch("https://api.resend.com/emails", {
          method: "POST",
          signal: AbortSignal.timeout(3000),
          headers: {
            Authorization: "Bearer " + env.RESEND_API_KEY,
            "Content-Type": "application/json",
            "Idempotency-Key": "playturf-welcome-" + job.user_id,
          },
          body: JSON.stringify({ from: "PlayTurf <" + env.AUTH_FROM_EMAIL + ">", to: [job.email], subject: "Welcome to PlayTurf", html }),
        });
      } catch {
        console.warn("welcome_email delivery request failed");
        continue;
      }
      const result = await delivery.json().catch(() => ({}));
      let update;
      if (delivery.ok && typeof result.id === "string") {
        update = { status: "accepted", provider_id: result.id };
      } else if (delivery.status === 422) {
        update = { status: "failed" };
      } else {
        if (delivery.status === 429) break;
        continue;
      }
      const saved = await serviceDb("welcome_email_outbox?user_id=eq." + job.user_id + "&attempts=eq." + job.attempt +
        "&status=eq.pending", "PATCH", update);
      if (!saved.ok) throw new Error("Outbox update unavailable");
    }
    return res.status(204).end();
  } catch {
    console.warn("welcome_email worker failed");
    return res.status(503).end();
  }
}
