import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { test } from "node:test";
import { createEmailOtpHandler } from "../api/email-otp.mjs";
import { verifyQStash, verifyResend } from "./email-webhooks.mjs";

const env = {
  EMAIL_OTP_ENABLED: "true", APP_URL: "https://play-turf.test",
  VITE_SUPABASE_URL: "https://supabase.test", VITE_SUPABASE_ANON_KEY: "public",
  UPSTASH_REDIS_REST_URL: "https://redis.test", UPSTASH_REDIS_REST_TOKEN: "redis",
  AUTH_OTP_SECRET: "test-only-secret-of-at-least-32-bytes", VERCEL: "1",
};
const base = { email: " Player@Example.test ", action: "send", mode: "login", captcha: "test-widget" };

function fixture({ sendRetry = 0, sendStatus = 200, sendError, verifyStatus = 200, verification = 0, brokenRedis = false, metricsStatus = 200, allowedOrigins } = {}) {
  const requests = [];
  let current;
  const serve = createEmailOtpHandler({ ...env, EMAIL_OTP_ALLOWED_ORIGINS: allowedOrigins }, async (input, options) => {
    const url = new URL(input);
    const body = options.body ? JSON.parse(options.body) : undefined;
    if (url.hostname === "redis.test") {
      if (brokenRedis) throw new Error("offline");
      assert.ok(!JSON.stringify(body).includes("player@example.test"));
      assert.ok(!JSON.stringify(body).includes("654321"));
      if (body[0] === "SET") { current = body[2]; return Response.json({ result: "OK" }); }
      if (body[1].includes("ZREMRANGEBYSCORE")) return Response.json({ result: sendRetry });
      if (body[1].includes("attempts == 5")) return Response.json({ result: current === body.at(-1) ? verification : -1 });
      if (body[1].includes("KEYS[3])")) current = undefined;
      return Response.json({ result: 1 });
    }
    requests.push({ url, body });
    if (url.pathname.endsWith("/email_auth_admin_metrics")) return Response.json({}, { status: metricsStatus });
    if (url.pathname.endsWith("/otp")) return Response.json(sendError ? { error_code: sendError, code: sendStatus } : {}, { status: sendStatus });
    return Response.json({ access_token: "session", refresh_token: "refresh" }, { status: verifyStatus });
  });
  const call = async (body, origin = env.APP_URL, authorization, method = "POST") => {
    const headers = {};
    const res = {
      setHeader(name, value) { headers[name.toLowerCase()] = value; },
      status(code) { this.code = code; return this; },
      json(value) { this.value = value; },
      end() {},
    };
    await serve({ method, headers: { origin, authorization, "x-forwarded-for": "192.0.2.1" }, body }, res);
    return { code: res.code, value: res.value, headers };
  };
  return { call, requests };
}

test("admin metrics preserve authentication and authorization failures", async () => {
  const { call, requests } = fixture();
  assert.equal((await call({ action: "metrics" })).code, 401);
  assert.equal(requests.length, 0);
  for (const [metricsStatus, expected] of [[401, 401], [403, 403], [500, 503]]) {
    const guarded = fixture({ metricsStatus });
    assert.equal((await guarded.call({ action: "metrics" }, env.APP_URL, "Bearer fixture")).code, expected);
    assert.equal(guarded.requests.length, 1);
  }
});

test("admin login, registration and customer email login send native OTP with the correct create intent", async () => {
  for (const mode of ["login", "register", "continue"]) {
    const { call, requests } = fixture();
    const response = await call({ ...base, mode, ...(mode === "register" ? { name: "Player Name" } : {}) });
    assert.equal(response.code, 200);
    assert.match(response.value.challenge, /^[\w-]{36}$/);
    assert.equal(requests[0].body.create_user, mode !== "login");
    assert.equal(requests[0].body.email, "player@example.test");
    assert.equal(requests[0].body.gotrue_meta_security.captcha_token, "test-widget");
    if (mode === "continue") {
      assert.equal(requests[0].body.data, undefined);
      const verified = await call({ ...base, mode, action: "verify", challenge: response.value.challenge, code: "654321" });
      assert.equal(verified.value.access_token, "session");
    }
  }
});

test("unknown address and delivery rejection have the same public response shape", async () => {
  for (const [sendStatus, sendError] of [[400, "user_not_found"], [500, "unexpected_failure"]]) {
    const { call } = fixture({ sendStatus, sendError });
    const response = await call(base);
    assert.equal(response.code, 200);
    assert.deepEqual(Object.keys(response.value).sort(), ["challenge", "retryAfter"]);
  }
});

test("requests fail closed without Redis, and throttled sends never reach Supabase", async () => {
  for (const [options, status] of [[{ sendRetry: 35 }, 429], [{ brokenRedis: true }, 503]]) {
    const { call, requests } = fixture(options);
    assert.equal((await call(base)).code, status);
    assert.equal(requests.length, 0);
  }
});

test("rejects invalid CAPTCHA and cross-origin requests", async () => {
  const { call, requests } = fixture({ sendStatus: 400, sendError: "captcha_failed" });
  assert.equal((await call(base, "https://unrelated.test")).code, 403);
  assert.equal(requests.length, 0);
  assert.equal((await call(base)).value.error, "captcha");
});

test("email codes use the callback from an explicitly allowed app origin", async () => {
  const alias = "https://play-turf-preview.test";
  const { call, requests } = fixture({ allowedOrigins: alias });
  assert.equal((await call(base, alias + ".unrelated.test")).code, 403);
  assert.equal((await call(base, alias)).code, 200);
  assert.equal(requests[0].url.searchParams.get("redirect_to"), alias + "/auth/callback/");
});

test("a separately hosted frontend can preflight the OTP API only from an allowed origin", async () => {
  const pages = "https://playturf.pages.test";
  const { call, requests } = fixture({ allowedOrigins: pages });
  const rejected = await call(undefined, pages + ".other.test", undefined, "OPTIONS");
  assert.equal(rejected.code, 403);
  assert.equal(rejected.headers["access-control-allow-origin"], undefined);
  const preflight = await call(undefined, pages, undefined, "OPTIONS");
  assert.equal(preflight.code, 204);
  assert.equal(preflight.headers["access-control-allow-origin"], pages);
  assert.equal(preflight.headers["access-control-allow-methods"], "POST");
  assert.equal(preflight.headers.vary, "Origin");
  assert.equal(requests.length, 0);
  const sent = await call({ ...base, mode: "continue" }, pages);
  assert.equal(sent.code, 200);
  assert.equal(sent.headers["access-control-allow-origin"], pages);
});

test("verification requires a challenge, consumes it on success and refuses recovery mode", async () => {
  const { call, requests } = fixture();
  const { value } = await call(base);
  const verify = { ...base, action: "verify", challenge: value.challenge, code: "654321" };
  assert.equal((await call({ ...verify, mode: "recovery" })).code, 400);
  assert.equal((await call(verify)).value.access_token, "session");
  assert.equal(requests.at(-1).body.type, "email");
  assert.equal((await call(verify)).value.error, "expired");
});

test("invalid code and verification lockout expose no provider details", async () => {
  for (const [verification, expected] of [[0, "code"], [-2, "locked"], [900, "locked"]]) {
    const { call } = fixture({ verification, verifyStatus: 403 });
    const sent = await call(base);
    const result = await call({ ...base, action: "verify", challenge: sent.value.challenge, code: "654321" });
    assert.equal(result.value.error, expected);
  }
});

test("QStash validates rotating keys, exact body, audience and expiry", () => {
  const body = Buffer.from("{}");
  const url = "https://play-turf.test/api/welcome-email";
  const key = "test-next-key";
  const encode = data => Buffer.from(JSON.stringify(data)).toString("base64url");
  const header = encode({ alg: "HS256" });
  const payload = encode({
    iss: "Upstash", sub: url, nbf: 100, exp: 200, body: createHash("sha256").update(body).digest("base64url"),
  });
  const signature = header + "." + payload + "." + createHmac("sha256", key).update(header + "." + payload).digest("base64url");
  assert.equal(verifyQStash(signature, body, url, ["old", key], 150), true);
  assert.equal(verifyQStash(signature, Buffer.from("{ }"), url, [key], 150), false);
  assert.equal(verifyQStash(signature, body, url + "/", [key], 150), false);
  assert.equal(verifyQStash(signature, body, url, [key], 201), false);
});

test("Resend validates raw bytes and rejects stale signatures", () => {
  const body = Buffer.from("{}");
  const secret = Buffer.from("test-resend-key");
  const signature = createHmac("sha256", secret).update("evt.1000.").update(body).digest("base64");
  const headers = { "svix-id": "evt", "svix-timestamp": "1000", "svix-signature": "v1," + signature };
  assert.equal(verifyResend(headers, body, "whsec_" + secret.toString("base64"), 1001), true);
  assert.equal(verifyResend(headers, Buffer.from("{ }"), "whsec_" + secret.toString("base64"), 1001), false);
  assert.equal(verifyResend(headers, body, "whsec_" + secret.toString("base64"), 1400), false);
});
