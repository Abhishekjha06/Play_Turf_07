import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { createOtpLimits } from "../server/email-otp-limits.mjs";

const modes = new Set(["login", "register", "continue"]);
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const challengePattern = /^[0-9a-f-]{36}$/;
const tokenPattern = /^[0-9]{6}$/;
const route = "/auth/callback/";

function reply(res, status, body) {
  if (status === 429 && body.retryAfter) res.setHeader("Retry-After", String(body.retryAfter));
  res.status(status).json(body);
}

function createRedis(url, token, transport) {
  const run = async (...command) => {
    const response = await transport(url, {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(4000),
    });
    const body = await response.json();
    if (!response.ok || body.error) throw new Error("Redis unavailable");
    return body.result;
  };
  return {
    eval: (script, keys, args) => run("EVAL", script, keys.length, ...keys, ...args),
    set: (key, value, options) => run("SET", key, value, ...(options.nx ? ["NX"] : []), "EX", options.ex),
    ttl: key => run("TTL", key),
  };
}

export function createEmailOtpHandler(env, transport = fetch) {
  const supabaseUrl = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const supabaseAnonKey = env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
  return async function emailOtp(req, res) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Vary", "Origin");
    if (req.method !== "POST" && req.method !== "OPTIONS") return reply(res, 405, { error: "method" });
    if (!env.APP_URL) return reply(res, 503, { error: "unavailable" });
    try {
      const origins = [env.APP_URL, ...(env.EMAIL_OTP_ALLOWED_ORIGINS || "").split(",").map(value => value.trim()).filter(Boolean)]
        .map(value => new URL(value).origin);
      const origin = req.headers.origin;
      if (!origins.includes(origin)) return reply(res, 403, { error: "origin" });
      res.setHeader("Access-Control-Allow-Origin", origin);
      if (req.method === "OPTIONS") {
        res.setHeader("Access-Control-Allow-Methods", "POST");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type");
        return res.status(204).end();
      }
      if (env.EMAIL_OTP_ENABLED !== "true" || !supabaseUrl || !supabaseAnonKey ||
          !env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN || (env.AUTH_OTP_SECRET?.length ?? 0) < 32) {
        return reply(res, 503, { error: "unavailable" });
      }
      const ip = env.VERCEL
        ? req.headers["x-forwarded-for"]
        : req.socket?.remoteAddress;
      if (typeof ip !== "string" || !isIP(ip)) return reply(res, 503, { error: "unavailable" });
      const input = req.body;
      if (!input || typeof input !== "object" || JSON.stringify(input).length > 8192) {
        return reply(res, 400, { error: "invalid" });
      }
      const limits = createOtpLimits(createRedis(env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN, transport), env.AUTH_OTP_SECRET);
      const callAuth = async (path, payload, accessToken) => {
        const response = await transport(new URL("/auth/v1/" + path, supabaseUrl), {
          method: "POST",
          headers: {
            apikey: supabaseAnonKey,
            ...(accessToken && { Authorization: "Bearer " + accessToken }),
            "Content-Type": "application/json",
          },
          ...(payload && { body: JSON.stringify(payload) }),
          signal: AbortSignal.timeout(10_000),
        });
        return { response, body: await response.json().catch(() => ({})) };
      };
      const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
      if (!emailPattern.test(email) || email.length > 254 || !modes.has(input.mode)) {
        return reply(res, 400, { error: "invalid" });
      }
      if (input.action === "send") {
        const name = typeof input.name === "string" ? input.name.trim() : "";
        if (input.mode === "register" && (name.length < 2 || name.length > 80)) {
          return reply(res, 400, { error: "invalid" });
        }
        if (typeof input.captcha !== "string" || !input.captcha || input.captcha.length > 2048) {
          return reply(res, 400, { error: "captcha" });
        }
        const id = randomUUID();
        const retryAfter = await limits.reserveSend(email, ip, id);
        if (retryAfter) {
          return reply(res, 429, { error: "limited", retryAfter });
        }
        const security = { gotrue_meta_security: { captcha_token: input.captcha } };
        const payload = {
          email,
          create_user: input.mode !== "login",
          ...(input.mode === "register" && { data: { full_name: name } }),
          ...security,
        };
        const { response, body } = await callAuth("otp?redirect_to=" + encodeURIComponent(origin + route), payload);
        if (!response.ok && (body.error_code ?? body.code) === "captcha_failed") {
          await limits.releaseCaptchaFailure(email, id);
          return reply(res, 400, { error: "captcha" });
        }
        // Conceal account existence and provider per-address failures.
        // Provider-wide failures use a generic response without leaking details.
        await limits.createChallenge(email, input.mode, id);
        return reply(res, 200, { challenge: id, retryAfter: 60 });
      }
      if (input.action !== "verify" || typeof input.challenge !== "string" || !challengePattern.test(input.challenge) ||
          typeof input.code !== "string" || !tokenPattern.test(input.code)) {
        return reply(res, 400, { error: "invalid" });
      }
      const retryAfter = await limits.reserveVerification(email, input.mode, input.challenge, ip);
      if (retryAfter === -1) return reply(res, 400, { error: "expired" });
      if (retryAfter > 0) {
        return reply(res, 429, { error: "locked", retryAfter });
      }
      const { response, body } = await callAuth("verify", {
        email, token: input.code, type: "email",
      });
      if (!response.ok || !body.access_token || !body.refresh_token) {
        if (retryAfter === -2) {
          return reply(res, 429, { error: "locked", retryAfter: 900 });
        }
        if (response.status >= 500) return reply(res, 503, { error: "unavailable" });
        return reply(res, 400, { error: "code" });
      }
      if (!await limits.consume(email, input.mode, input.challenge)) {
        await callAuth("logout?scope=local", {}, body.access_token);
        return reply(res, 400, { error: "expired" });
      }
      return reply(res, 200, { access_token: body.access_token, refresh_token: body.refresh_token });
    } catch {
      console.warn("email_otp request failed");
      return reply(res, 503, { error: "unavailable" });
    }
  };
}

export default createEmailOtpHandler(process.env);
