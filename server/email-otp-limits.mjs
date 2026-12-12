import { createHmac } from "node:crypto";

const HOUR = 3600;
const CHALLENGE_TTL = 300;
const SEND = `
local now = tonumber(redis.call('TIME')[1])
local remaining = redis.call('TTL', KEYS[3])
if remaining > 0 then return remaining end
for i = 1, 2 do
  redis.call('ZREMRANGEBYSCORE', KEYS[i], '-inf', now - 3600)
  if redis.call('ZCARD', KEYS[i]) >= tonumber(ARGV[i]) then
    local oldest = redis.call('ZRANGE', KEYS[i], 0, 0, 'WITHSCORES')
    return math.max(1, 3600 - now + tonumber(oldest[2]))
  end
end
for i = 1, 2 do
  redis.call('ZADD', KEYS[i], now, ARGV[3])
  redis.call('EXPIRE', KEYS[i], 3600)
end
redis.call('SET', KEYS[3], ARGV[3], 'EX', 60)
return 0
`;

const VERIFY = `
local lock = redis.call('TTL', KEYS[2])
if lock > 0 then return lock end
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return -1 end
local attempts = redis.call('INCR', KEYS[3])
if attempts == 1 then redis.call('EXPIRE', KEYS[3], 300) end
if attempts == 5 then redis.call('SET', KEYS[2], '1', 'EX', 900) end
return attempts == 5 and -2 or 0
`;

const CONSUME = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
redis.call('DEL', KEYS[1], KEYS[2], KEYS[3])
return 1
`;

export function createOtpLimits(redis, key) {
  const digest = (kind, value) => createHmac("sha256", key).update(kind + ":" + value).digest("hex");
  const prefix = "playturf:otp:v1:";
  const emailKey = email => prefix + digest("email", email);
  const ipKey = ip => prefix + digest("ip", ip);
  const challengeKey = (email, mode) => emailKey(email) + ":" + mode;
  const verifyKeys = (email, mode, id) => [
    challengeKey(email, mode), emailKey(email) + ":lock", prefix + "attempt:" + id,
  ];

  return {
    reserveSend: (email, ip, id) => redis.eval(SEND, [
      emailKey(email) + ":send", ipKey(ip) + ":send", emailKey(email) + ":cooldown",
    ], [5, 20, id]),
    releaseCaptchaFailure: (email, id) => redis.eval(
      "if redis.call('GET',KEYS[2]) == ARGV[1] then redis.call('DEL',KEYS[2]) end; return redis.call('ZREM',KEYS[1],ARGV[1])",
      [emailKey(email) + ":send", emailKey(email) + ":cooldown"], [id],
    ),
    createChallenge: (email, mode, id) => redis.set(challengeKey(email, mode), id, { ex: CHALLENGE_TTL }),
    async reserveVerification(email, mode, id, ip) {
      const ipBucket = ipKey(ip) + ":verify";
      const count = await redis.eval(
        "local n = redis.call('INCR',KEYS[1]); if n == 1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return n",
        [ipBucket], [HOUR],
      );
      if (count > 60) return Math.max(1, await redis.ttl(ipBucket));
      return redis.eval(VERIFY, verifyKeys(email, mode, id), [id]);
    },
    consume: (email, mode, id) => redis.eval(CONSUME, verifyKeys(email, mode, id), [id]),
    count: name => {
      const day = new Date().toISOString().slice(0, 10);
      return redis.eval(
        "local n = redis.call('HINCRBY',KEYS[1],ARGV[1],1); redis.call('EXPIRE',KEYS[1],2592000); return n",
        [prefix + "metrics:" + day], [name],
      );
    },
    metrics: () => redis.hgetall(prefix + "metrics:" + new Date().toISOString().slice(0, 10)),
  };
}
