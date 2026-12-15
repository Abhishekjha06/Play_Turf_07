import { api } from "@/lib/api";
import type { User } from "@/data/seed";
import { getSupabase, withTimeout, clearSupabaseCache } from "@/lib/supabase";
import { DEFAULT_AVATAR_ID } from "@/lib/avatars";
import { loadSessionProfile } from "@/lib/session-profile";
import type { SupabaseClient, User as SupabaseUser } from "@supabase/supabase-js";

// minimal store using plain event emitter pattern
type Listener = () => void;
let _user: User | null = null;
let _loading = true;
const listeners = new Set<Listener>();
const emit = () => listeners.forEach((l) => l());

export function getUser() { return _user; }
export function isLoading() { return _loading; }

/**
 * Fetch the mascot avatar for a user id, falling back to the default avatar.
 */
async function fetchAvatar(supabase: SupabaseClient, userId: string): Promise<string> {
  const { data: profile, error } = await loadSessionProfile(supabase, userId);
  if (error) console.warn("Profile fetch error:", error);
  return profile?.avatar_id || DEFAULT_AVATAR_ID;
}

/**
 * Build the customer profile shown in the app from the session and saved avatar.
 */
function mapAuthUser(user: SupabaseUser, avatarId: string): User {
  return {
    user_id: user.id,
    email: user.email || "",
    name: user.user_metadata?.full_name || user.user_metadata?.name || "Player",
    picture: user.user_metadata?.avatar_url || user.user_metadata?.picture || "",
    avatar_id: avatarId,
  };
}

// ── Session revalidation scheduling ──────────────────────────────────────────
// When getUser() fails transiently (network blip / timeout) we keep the locally
// cached session but never trust it indefinitely: a one-shot timer re-validates
// it. `validationEpoch` makes stale timers harmless — every refreshUser() and
// signOut() bumps the epoch, so a timer that fires after a logout or account
// switch becomes a no-op instead of validating the NEW user's session.
let revalidateTimer: ReturnType<typeof setTimeout> | null = null;
let validationEpoch = 0;
let latestRefresh: Promise<void> | undefined;

function clearRevalidation() {
  if (revalidateTimer) {
    clearTimeout(revalidateTimer);
    revalidateTimer = null;
  }
}

function scheduleRevalidation(delayMs = 30_000) {
  clearRevalidation();
  const epoch = validationEpoch;
  revalidateTimer = setTimeout(() => {
    revalidateTimer = null;
    if (epoch === validationEpoch) void refreshUser();
  }, delayMs);
}

export async function refreshUser() {
  const epoch = ++validationEpoch;
  const refresh = Promise.resolve().then(() => refreshSnapshot(epoch));
  latestRefresh = refresh;
  await refresh;

  // An auth event may have started a newer snapshot while this one
  // was pending. Navigation callers need the result of that newer snapshot.
  let completed = refresh;
  while (latestRefresh && latestRefresh !== completed) {
    completed = latestRefresh;
    await completed;
  }
}

async function refreshSnapshot(epoch: number) {
  if (epoch !== validationEpoch) return;
  clearRevalidation();
  _loading = true; emit();
  initSupabaseListener(); // lazy init on first use

  try {
    const supabase = await getSupabase();

    // ── STEP 1: Optimistic restore from the persisted session (UI only) ──
    // getSession() reads from localStorage without hitting the server, so the
    // token has NOT been validated yet. We render it to avoid a flicker, then
    // immediately validate below.
    const { data: { session } } = await withTimeout(supabase.auth.getSession());
    if (epoch !== validationEpoch) return;
    const sessionUser = session?.user;
    const avatarRequest = sessionUser ? fetchAvatar(supabase, sessionUser.id).then(avatar => {
      if (epoch === validationEpoch) {
        _user = mapAuthUser(sessionUser, avatar);
        _loading = false; emit();
      }
      return avatar;
    }) : Promise.resolve(null);

    // ── STEP 2: Server-side validation — the REAL security check ──
    // getUser() sends the access token to Supabase Auth, which verifies the
    // JWT signature and expiry. Retry once first — a single failure can be a
    // transient network blip, which must not log the user out.
    // The profile read and token validation can share the same network round trip.
    // Wait for the profile to settle even if validation times out so it cannot publish late.
    const [cachedAvatar, validation] = await Promise.allSettled([
      avatarRequest,
      withTimeout(supabase.auth.getUser(), 8000),
    ]);
    if (epoch !== validationEpoch) return;
    if (validation.status === "rejected") throw validation.reason;
    let { data: { user: validatedUser }, error: authError } = validation.value;
    if (authError || !validatedUser) {
      ({ data: { user: validatedUser }, error: authError } = await withTimeout(
        supabase.auth.getUser(), 8000
      ));
    }
    if (epoch !== validationEpoch) return;

    if (authError || !validatedUser) {
      const status = (authError as { status?: number } | null)?.status;
      const isRejectedByServer = status === 401 || status === 403; // revoked / invalid token
      if (isRejectedByServer || !session?.user) {
        console.warn("getUser() validation failed — session is invalid, revoked, or expired:", authError);
        await supabase.auth.signOut();
        if (epoch !== validationEpoch) return;
        _user = null;
      } else {
        // Network/timeout/5xx while a local session exists: keep the
        // session-derived user TEMPORARILY (signing out here used to bounce
        // users who had JUST signed in straight back to /login) and
        // re-validate shortly — the session is never trusted indefinitely.
        console.warn("getUser() failed transiently — keeping session user, re-validating shortly:", authError);
        scheduleRevalidation();
      }
    } else {
      const avatar = cachedAvatar.status === "fulfilled" && cachedAvatar.value && validatedUser.id === sessionUser?.id
        ? cachedAvatar.value
        : await fetchAvatar(supabase, validatedUser.id);
      if (epoch !== validationEpoch) return;
      _user = mapAuthUser(validatedUser, avatar);
    }
  } catch (err) {
    if (epoch !== validationEpoch) return;
    // withTimeout() throws on timeout — same transient-failure policy: keep an
    // existing session-derived user and re-validate, otherwise stay signed out.
    console.error("Supabase refreshUser error:", err);
    if (_user) scheduleRevalidation();
  }

  _loading = false; emit();
}

export let _supabaseInit = false;
export function initSupabaseListener() {
  if (_supabaseInit) return;
  _supabaseInit = true;
  getSupabase().then(supabase => {
    let pendingRefresh: ReturnType<typeof setTimeout> | undefined;
    supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        clearTimeout(pendingRefresh);
        validationEpoch++;
        clearRevalidation();
        _user = null;
        _loading = false;
        emit();
        return;
      }
      if (!session?.user || !["SIGNED_IN", "TOKEN_REFRESHED", "USER_UPDATED"].includes(event)) return;
      // Supabase holds its auth lock until this callback returns.
      clearTimeout(pendingRefresh);
      const epoch = validationEpoch;
      pendingRefresh = setTimeout(() => {
        if (epoch === validationEpoch) void refreshUser();
      }, 0);
    });
  }).catch(err => {
    console.error("Failed to setup Supabase auth state listener:", err);
    _loading = false; emit();
  });
}

// Lazy init happens via refreshUser() or useAuth() — never at module load

/**
 * Persists the selected mascot avatar to the user's own profile (Supabase)
 * and updates the in-memory store so every mounted component re-renders.
 */
export async function updateUserAvatar(avatarId: string) {
  await api.updateAvatar(avatarId);
  if (_user) {
    _user = { ..._user, avatar_id: avatarId };
    emit();
  }
}

export async function requestOtp(phone: string) {
  await api.requestOtp(phone);
}

export async function signInWithOtp(phone: string, otp: string, name?: string) {
  _user = await api.verifyOtp({ phone, otp, name });
  emit();
}

/**
 * Remove any leftover auth artifacts from superseded/mock flows so that no
 * stale credentials survive a sign-out. Idempotent and safe to call anytime.
 */
function clearStaleAuthArtifacts() {
  try {
    localStorage.removeItem("client_token");
    localStorage.removeItem("client_id");
    localStorage.removeItem("access_token");
  } catch {
    /* localStorage may be unavailable (private mode) — ignore */
  }
}

export async function signOut() {
  validationEpoch++; // any pending revalidation timer must not fire for the next session
  clearRevalidation();
  await api.logout();
  clearStaleAuthArtifacts();
  clearSupabaseCache();
  _user = null;
  _loading = false;
  emit();
}

export function subscribe(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
