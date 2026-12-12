import { createHash, createHmac, timingSafeEqual } from "node:crypto";

function equal(left, right) {
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += Buffer.byteLength(chunk);
    if (size > 32_768) throw new Error("Body too large");
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export function verifyQStash(signature, body, url, keys, now = Date.now() / 1000) {
  try {
    const segments = signature.split(".");
    if (segments.length !== 3) return false;
    const [header, payload, digest] = segments;
    if (JSON.parse(Buffer.from(header, "base64url")).alg !== "HS256") return false;
    if (!keys.filter(Boolean).some(key => equal(createHmac("sha256", key).update(header + "." + payload).digest(), Buffer.from(digest, "base64url")))) return false;
    const claims = JSON.parse(Buffer.from(payload, "base64url"));
    return claims.iss === "Upstash" && claims.sub === url &&
      Number.isFinite(claims.nbf) && claims.nbf <= now && Number.isFinite(claims.exp) && claims.exp > now &&
      equal(createHash("sha256").update(body).digest(), Buffer.from(claims.body, "base64url"));
  } catch {
    return false;
  }
}

export function verifyResend(headers, body, secret, now = Date.now() / 1000) {
  const id = headers["svix-id"];
  const timestamp = headers["svix-timestamp"];
  const signatures = headers["svix-signature"];
  if (typeof id !== "string" || typeof timestamp !== "string" || typeof signatures !== "string" ||
      !/^\d+$/.test(timestamp) || Math.abs(now - Number(timestamp)) > 300 || !secret?.startsWith("whsec_")) return false;
  const digest = createHmac("sha256", Buffer.from(secret.slice(6), "base64"))
    .update(id + "." + timestamp + ".").update(body).digest();
  return signatures.split(" ").some(signature =>
    signature.startsWith("v1,") && equal(digest, Buffer.from(signature.slice(3), "base64")));
}

export async function serviceDb(env, path, method, payload, headers = {}) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  return fetch(new URL("/rest/v1/" + path, env.SUPABASE_URL || env.VITE_SUPABASE_URL), {
    method,
    signal: AbortSignal.timeout(5000),
    headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", ...headers },
    body: JSON.stringify(payload),
  });
}
