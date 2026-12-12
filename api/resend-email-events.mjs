import { readBody, serviceDb, verifyResend } from "../server/email-webhooks.mjs";

export const config = { api: { bodyParser: false } };

const tracked = new Set(["email.sent", "email.delivered", "email.delivery_delayed", "email.bounced", "email.failed", "email.complained", "email.suppressed"]);

export async function handleResendEmailEvents(req, res, env) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).end();
  if (!env.RESEND_WEBHOOK_SECRET || !env.AUTH_FROM_EMAIL || !(env.SUPABASE_URL || env.VITE_SUPABASE_URL) ||
      !env.SUPABASE_SERVICE_ROLE_KEY) return res.status(503).end();
  try {
    const body = await readBody(req);
    if (!verifyResend(req.headers, body, env.RESEND_WEBHOOK_SECRET)) return res.status(401).end();
    const event = JSON.parse(body);
    const from = typeof event.data?.from === "string" ? event.data.from : "";
    const sender = (from.match(/<([^>]+)>$/)?.[1] || from).toLowerCase();
    if (!tracked.has(event.type) || sender !== env.AUTH_FROM_EMAIL.toLowerCase()) return res.status(204).end();
    if (typeof event.data?.email_id !== "string") return res.status(400).end();
    const result = await serviceDb(env, "email_delivery_events?on_conflict=event_id", "POST", {
      event_id: req.headers["svix-id"], provider_id: event.data.email_id, event_type: event.type,
    }, { Prefer: "resolution=ignore-duplicates,return=minimal" });
    if (!result.ok) throw new Error("Delivery event unavailable");
    return res.status(204).end();
  } catch {
    console.warn("resend_email_events request failed");
    return res.status(503).end();
  }
}

export default function resendEmailEvents(req, res) {
  return handleResendEmailEvents(req, res, process.env);
}
