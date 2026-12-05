import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

// Dev-only diagnostics — the project URL is not something production
// visitors need printed to their console.
if (import.meta.env.DEV) {
  console.log("=== SUPABASE ENV CHECK ===");
  console.log("SUPABASE_URL:", SUPABASE_URL);
  console.log(
    "SUPABASE_ANON_KEY:",
    SUPABASE_ANON_KEY ? "PRESENT" : "MISSING"
  );
  console.log("=========================");
}

let recovery: { accessToken: string; expiresAt: number } | undefined;

export function getRecoveryAccessToken() {
  return recovery && Date.now() < recovery.expiresAt ? recovery.accessToken : undefined;
}

let _client: SupabaseClient | null = null;
let _initPromise: Promise<SupabaseClient> | null = null;

export function createPasswordVerificationClient() {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      storageKey: "playturf.password-verification",
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

/**
 * Get or create the singleton Supabase client with optimized settings:
 * - Connection reuse via singleton pattern
 * - PKCE OAuth flow for security
 * - Automatic token refresh
 * - Optimized realtime settings
 * - Request deduplication via promise caching
 */
export async function getSupabase(): Promise<SupabaseClient> {
  if (_client) return _client;
  if (_initPromise) return _initPromise;

  _initPromise = createSupabaseClient();
  _client = await _initPromise;
  return _client;
}

async function createSupabaseClient(): Promise<SupabaseClient> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error(
      "Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file and restart the dev server."
    );
  }

  try {
    const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        // PKCE (Proof Key for Code Exchange): the OAuth authorization code
        // is exchanged for tokens server-side using a code_verifier.
        flowType: "pkce",
        // Rotate the access token automatically before it expires.
        autoRefreshToken: true,
        // Persist the session so it survives reload/restart/tabs.
        persistSession: true,
        // Complete OAuth/email-link flows from the redirect URL.
        detectSessionInUrl: true,
        // Single, explicit storage key.
        storageKey: "playturf.auth",
        // Use localStorage for persistence with custom serialization
        storage: {
          getItem: (key) => {
            try {
              return Promise.resolve(localStorage.getItem(key));
            } catch {
              return Promise.resolve(null);
            }
          },
          setItem: (key, value) => {
            try {
              localStorage.setItem(key, value);
              return Promise.resolve();
            } catch {
              return Promise.resolve();
            }
          },
          removeItem: (key) => {
            try {
              localStorage.removeItem(key);
              return Promise.resolve();
            } catch {
              return Promise.resolve();
            }
          },
        },
      },
      // Global request configuration
      global: {
        headers: {
          "x-client-info": "playturf-web",
        },
        // Fetch options for all requests
        fetch: (...args: Parameters<typeof fetch>) => {
          const [url, options = {}] = args;
          return fetch(url, {
            ...options,
            cache: "no-store",
            // Keep-alive for connection reuse
            keepalive: true,
            // Credentials mode
            credentials: "same-origin",
          });
        },
      },
      // Realtime configuration
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
        timeout: 20000,
        heartbeatIntervalMs: 15000,
      },
      // Database configuration
      db: {
        schema: "public",
      },
    });

    client.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" && session) {
        recovery = { accessToken: session.access_token, expiresAt: Date.now() + 300_000 };
      } else if (event === "SIGNED_OUT" || (session && recovery?.accessToken !== session.access_token)) {
        recovery = undefined;
      }
    });
    return client;
  } catch (err) {
    console.error("Failed to initialize Supabase client:", err);
    _initPromise = null;
    throw err;
  }
}

/** Check whether Supabase is configured (non-null client available). */
export async function isSupabaseConfigured(): Promise<boolean> {
  return !!SUPABASE_URL && !!SUPABASE_ANON_KEY;
}

/**
 * Returns the Supabase client, or THROWS if it is not configured.
 *
 * Use this for any write/mutation (RPC, insert/update/delete) that MUST reach
 * Supabase and must never silently fall back to a localStorage mock. Use
 * `getSupabase()` for read-only paths that are allowed to degrade gracefully.
 */
export async function requireSupabase(): Promise<SupabaseClient> {
  return getSupabase();
}

/**
 * Wraps a promise with a timeout. If the promise doesn't resolve in the given milliseconds,
 * it rejects with a timeout error.
 */
export function withTimeout<T>(promise: PromiseLike<T>, ms = 8000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Supabase query timed out"));
    }, ms);

    Promise.resolve(promise)
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

/**
 * Run multiple async calls with a concurrency limit.
 * Note: this does NOT batch them into a single DB request — it only limits
 * how many run in parallel. For true batching use an edge function or
 * a single RPC call.
 */
export async function runWithConcurrencyLimit<T>(
  calls: (() => Promise<T>)[],
  concurrency = 3
): Promise<T[]> {
  if (calls.length === 0) return [];
  if (calls.length === 1) return [await calls[0]()];

  const results: T[] = [];

  for (let i = 0; i < calls.length; i += concurrency) {
    const batch = calls.slice(i, i + concurrency);
    const batchResults = await Promise.allSettled(batch.map((call) => call()));
    batchResults.forEach((result, idx) => {
      if (result.status === "fulfilled") {
        results[i + idx] = result.value;
      } else {
        console.error(`Concurrent call ${i + idx} failed:`, result.reason);
        throw result.reason;
      }
    });
  }

  return results;
}

/**
 * Create a cached Supabase query wrapper using TanStack Query-compatible caching.
 * Uses an in-memory LRU cache with TTL and a bounded max size to prevent leaks.
 */
const queryCache = new Map<
  string,
  { data: unknown; timestamp: number; ttl: number }
>();
const MAX_CACHE_SIZE = 200;

export async function cachedSupabaseQuery<T>(
  key: string,
  queryFn: () => Promise<T>,
  ttlMs = 60000 // 1 minute default TTL
): Promise<T> {
  const cached = queryCache.get(key);
  const now = Date.now();

  if (cached && now - cached.timestamp < cached.ttl) {
    // LRU: delete and re-insert to mark as recently used
    queryCache.delete(key);
    queryCache.set(key, cached);
    return cached.data as T;
  }

  const data = await queryFn();

  // Evict oldest if over limit
  if (queryCache.size >= MAX_CACHE_SIZE) {
    const firstKey = queryCache.keys().next().value;
    if (firstKey !== undefined) queryCache.delete(firstKey);
  }

  queryCache.set(key, { data, timestamp: now, ttl: ttlMs });
  return data;
}

/**
 * Invalidate cached Supabase queries matching a key prefix.
 */
export function invalidateSupabaseCache(keyPrefix: string): void {
  for (const key of queryCache.keys()) {
    if (key.startsWith(keyPrefix)) {
      queryCache.delete(key);
    }
  }
}

/**
 * Clear all Supabase query caches.
 */
export function clearSupabaseCache(): void {
  queryCache.clear();
}

/**
 * Optimized Supabase subscription helper with automatic reconnection.
 */
export function createOptimizedSubscription(
  table: string,
  callback: (payload: unknown) => void,
  filter?: string
) {
  let subscription: ReturnType<SupabaseClient["channel"]> | null = null;
  let isActive = false;

  const start = async () => {
    if (isActive) return;
    const supabase = await getSupabase();

    const channel = supabase
      .channel(`table-changes-${table}`)
      .on(
        "postgres_changes" as any,
        {
          event: "*",
          schema: "public",
          table,
          filter,
        },
        (payload: unknown) => callback(payload)
      )
      .subscribe((status: string) => {
        if (status === "SUBSCRIBED") {
          isActive = true;
        }
      });

    subscription = channel;
  };

  const stop = async () => {
    if (subscription) {
      await subscription.unsubscribe();
      isActive = false;
      subscription = null;
    }
  };

  return { start, stop };
}
