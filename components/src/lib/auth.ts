import { api } from "@/lib/api";
import type { User } from "@/data/seed";
import { getSupabase, withTimeout, clearSupabaseCache } from "@/lib/supabase";
import { DEFAULT_AVATAR_ID } from "@/lib/avatars";
import { loadSessionProfile } from "@/lib/session-profile";
import { isAuthSessionMissingError, type SupabaseClient, type User as SupabaseUser } from "@supabase/supabase-js";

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
// The epoch prevents an old request from restoring a signed-out or replaced account.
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
  initSupabaseListener(); // lazy init on first use
  let supabase: SupabaseClient | undefined;

  try {
    supabase = await getSupabase();
    const { data: { session }, error: sessionError } = await withTimeout(supabase.auth.getSession());
    if (epoch !== validationEpoch) return;
    if (sessionError) throw sessionError;
    if (!session) {
      if (_user) clearSupabaseCache();
      _user = null;
      return;
    }

    if (_user && _user.user_id !== session.user.id) clearPreviousAccount();

    // The persisted session tells us which account to check. Only Auth can verify it.
    const { data: { user }, error: authError } = await withTimeout(supabase.auth.getUser());
    if (epoch !== validationEpoch) return;
    if (authError) throw authError;
    if (!user) {
      clearSignedOutState();
      return;
    }
    if (user.id !== session.user.id) {
      // The session may have changed between the storage read and validation.
      clearPreviousAccount();
      scheduleRevalidation();
      return;
    }

    const currentAvatar = _user?.avatar_id || DEFAULT_AVATAR_ID;
    const avatar = await fetchAvatar(supabase, user.id).catch(() => currentAvatar);
    if (epoch === validationEpoch) _user = mapAuthUser(user, avatar);
  } catch (err) {
    if (epoch !== validationEpoch) return;
    const { status, code } = (err as { status?: number; code?: string } | null) ?? {};
    const missingSession = isAuthSessionMissingError(err) || code === "session_not_found" || code === "refresh_token_not_found";
    if (missingSession || status === 401 || status === 403) {
      clearSignedOutState();
      // Supabase usually removes missing sessions itself. Also discard credentials rejected by Auth.
      if (supabase) await withTimeout(supabase.auth.signOut({ scope: "local" })).catch(() => undefined);
    } else {
      // Keep the last verified account during a temporary outage and retry.
      scheduleRevalidation();
    }
  } finally {
    if (epoch === validationEpoch) {
      _loading = false;
      emit();
    }
  }
}

function clearPreviousAccount() {
  clearSupabaseCache();
  _user = null;
  _loading = true;
  emit();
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
        clearSignedOutState();
        return;
      }
      if (!session?.user || !["SIGNED_IN", "TOKEN_REFRESHED", "USER_UPDATED"].includes(event)) return;
      if (_user?.user_id !== session.user.id) {
        validationEpoch++;
        clearPreviousAccount();
      }
      // Supabase holds its auth lock until this callback returns.
      clearTimeout(pendingRefresh);
      const epoch = validationEpoch;
      pendingRefresh = setTimeout(() => {
        if (epoch === validationEpoch) void refreshUser();
      }, 0);
    });
    window.addEventListener("online", () => {
      if (revalidateTimer) void refreshUser();
    });
  }).catch(err => {
    _supabaseInit = false;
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

function clearSignedOutState() {
  validationEpoch++; // any pending revalidation timer must not fire for the next session
  clearRevalidation();
  clearStaleAuthArtifacts();
  clearSupabaseCache();
  _user = null;
  _loading = false;
  emit();
}

export async function signOut() {
  const epoch = ++validationEpoch;
  clearRevalidation();
  await api.logout();
  if (epoch === validationEpoch) clearSignedOutState();
}

export function subscribe(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
