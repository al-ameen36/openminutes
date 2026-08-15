import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useSyncExternalStore } from 'react';

import { getAppConfig } from '~/server/appConfig';

export type AuthState =
  | { status: 'loading'; token: null }
  | { status: 'disabled'; token: null }
  | { status: 'signed-out'; token: null }
  | {
      status: 'signed-in';
      token: string;
      user: { id: string; email: string | null; avatarUrl: string | null };
    };

let supabase: SupabaseClient | null = null;
let authState: AuthState = { status: 'loading', token: null };
let initialized = false;
const listeners = new Set<() => void>();
let unauthorizedRedirect: ((to: string) => void) | null = null;

function emit(): void {
  for (const listener of listeners) listener();
}

function sessionToState(
  session: Awaited<ReturnType<SupabaseClient['auth']['getSession']>>['data']['session'] | null,
): AuthState {
  if (!session) return { status: 'signed-out', token: null };
  const meta = session.user.user_metadata as { avatar_url?: string | null } | undefined;
  return {
    status: 'signed-in',
    token: session.access_token,
    user: {
      id: session.user.id,
      email: session.user.email ?? null,
      avatarUrl: typeof meta?.avatar_url === 'string' ? meta.avatar_url : null,
    },
  };
}

function setState(next: AuthState): void {
  if (next === authState) return;
  authState = next;
  emit();
}

/** Live snapshot for `useSyncExternalStore` (stable between changes). */
export function getAuthState(): AuthState {
  return authState;
}

export function subscribeAuth(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The Supabase client, once `initAuth` has configured it (or null in guest mode). */
export function getSupabase(): SupabaseClient | null {
  return supabase;
}

let supabaseProjectUrl: string | null = null;
let supabasePublishableKey: string | null = null;

/**
 * Project URL + publishable key for talking to the Storage REST API directly
 * (the browser uploads audio here to stay under Vercel's 4.5 MB function body
 * limit). Null until Supabase auth is enabled and initialised.
 */
export function getSupabaseHttp(): {
  url: string;
  publishableKey: string;
} | null {
  if (!supabaseProjectUrl || !supabasePublishableKey) return null;
  return {
    url: supabaseProjectUrl,
    publishableKey: supabasePublishableKey,
  };
}

/** Cluster-wide hook used by the sign-in page and route guards. */
export function useAuth(): AuthState {
  return useSyncExternalStore(subscribeAuth, getAuthState, getAuthState);
}

/**
 * Boots the session: loads server config, creates the browser Supabase client
 * (persisting the session) and subscribes to auth changes. Safe to call once
 * from the app root.
 */
export async function initAuth(): Promise<void> {
  if (initialized) return;
  initialized = true;
  try {
    // Transient server hiccup at boot shouldn't disable auth (which looks like
    // being logged out); retry a few times before giving up.
    let config;
    for (let attempt = 1; ; attempt++) {
      try {
        config = await getAppConfig();
        break;
      } catch (err) {
        if (attempt >= 3) throw err;
        await sleep(500 * attempt);
      }
    }
    if (!config.auth.enabled) {
      setState({ status: 'disabled', token: null });
      return;
    }

    supabase = createClient(config.auth.url, config.auth.publishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    });
    supabaseProjectUrl = config.auth.url;
    supabasePublishableKey = config.auth.publishableKey;

    supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' && !session && authState.status === 'signed-in') {
        // Another tab can emit SIGNED_OUT while storage still holds a valid
        // session (a refresh race between tabs, or a stale-401 wipe). Re-read
        // storage before treating this as a logout; a genuinely cleared
        // session reads back null and signs out as normal.
        void supabase?.auth.getSession().then(({ data }) => {
          setState(sessionToState(data.session));
        });
        return;
      }
      setState(sessionToState(session));
    });

    // Boot ordering matters: getSession() returns the stored session straight
    // from storage without validating the token, so an expired access token
    // would boot us "signed in" and then get rejected by the API a moment
    // later (the "kicked out on refresh" symptom). getUser() round-trips to
    // the Auth server, refreshes an expired token, and confirms the user still
    // exists before we ever present a signed-in state.
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session) {
      setState({ status: 'signed-out', token: null });
      return;
    }

    // A persisted session exists but may hold a stale/expired access token.
    // getUser() round-trips to the Auth server to confirm the user and refresh
    // the token if needed. A genuine auth failure clears the dead session; a
    // transient network error is retried rather than treated as a logout.
    let valid = false;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const { data, error } = await supabase.auth.getUser();
        if (!error && data.user) {
          valid = true;
          break;
        }
        if (error && !isRetryableAuthError(error)) break;
      } catch {
        // transient (thrown) failure — retry
      }
      if (attempt < 3) await sleep(500 * attempt);
    }
    if (!valid) {
      await clearSession();
      setState({ status: 'signed-out', token: null });
      return;
    }

    // Validated (the Auth server confirms the token, refreshing it if
    // expired): re-read the session so we hold the fresh access token.
    const fresh = await supabase.auth.getSession();
    setState(sessionToState(fresh.data.session));
  } catch (err) {
    console.error('[auth] failed to initialize', err);
    setState({ status: 'disabled', token: null });
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Whether a `getUser()` error means "couldn't reach the Auth server" (worth
 * retrying) rather than "this session is dead". Mirrors the server-side check. */
function isRetryableAuthError(error: { name?: string; status?: number }): boolean {
  if (error.name === 'AuthRetryableFetchError') return true;
  return error.status === undefined || error.status === 0 || error.status >= 500;
}

/** Access token for API request headers; null until a session is live. */
export function getAccessToken(): string | null {
  return authState.status === 'signed-in' ? authState.token : null;
}

/** JWT `exp` in ms, or null when the token can't be decoded. */
function jwtExpiryMs(token: string): number | null {
  try {
    const payload = token.split('.')[1];
    if (!payload) return null;
    const b64 = payload
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(payload.length / 4) * 4, '=');
    const exp = (JSON.parse(atob(b64)) as { exp?: number }).exp;
    return typeof exp === 'number' ? exp * 1000 : null;
  } catch {
    return null;
  }
}

/** Margin: tokens with less than this much life left are treated as stale. */
const REFRESH_MARGIN_MS = 60 * 1000;

/** One in-flight refresh, shared by every caller so concurrent requests can't
 * race Supabase's single-use refresh-token rotation. */
let refreshPromise: Promise<string | null> | null = null;

/**
 * Returns an access token that is safe to put on a request right now: the
 * current one while it's comfortably inside its expiry window, otherwise a
 * freshly refreshed one. Null when auth is off, no session, or the refresh
 * itself was rejected.
 *
 * `force` skips the expiry check (used after the server rejected a token, to
 * verify the session is genuinely recoverable before the caller decides the
 * user is logged out).
 */
export async function ensureFreshAccessToken(
  options: { force?: boolean } = {},
): Promise<string | null> {
  if (authState.status !== 'signed-in') return null;
  const current = authState.token;
  if (!options.force) {
    const expiry = jwtExpiryMs(current);
    if (expiry !== null && expiry > Date.now() + REFRESH_MARGIN_MS) return current;
  }
  if (!refreshPromise) {
    refreshPromise = doRefresh().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

/** Forces a refresh of the current session, returning the fresh token. */
export function refreshAccessToken(): Promise<string | null> {
  return ensureFreshAccessToken({ force: true });
}

async function doRefresh(): Promise<string | null> {
  if (!supabase || authState.status !== 'signed-in') return null;
  try {
    const { data, error } = await supabase.auth.refreshSession();
    if (error || !data.session) return null;
    setState(sessionToState(data.session));
    return data.session.access_token;
  } catch {
    return null;
  }
}

/**
 * Genuine logout: the refresh token itself was rejected, so the session is
 * really dead. The API layer calls this only after `refreshAccessToken()`
 * returned null — a recoverable 401 (expired access token, or a verification
 * hiccup) refreshes and retries instead, and must NOT reach this point, since
 * clearing storage here also signs out every other open tab.
 *
 * The local session must be gone BEFORE the redirect: window.location.assign
 * aborts the current page, and an in-flight signOut() would leave the session
 * in storage, so the sign-in page rehydrates as "signed in" and bounces right
 * back — an infinite sign-in loop.
 */
export async function handleUnauthorizedRequest(): Promise<void> {
  if (authState.status !== 'signed-in') return;
  await clearSession();
  setState({ status: 'signed-out', token: null });
  unauthorizedRedirect?.('/sign-in');
}

/** Lets the app root point auth redirects (sign-in) at the router. */
export function setUnauthorizedRedirect(redirect: ((to: string) => void) | null) {
  unauthorizedRedirect = redirect;
}

/** Removes the session from this tab/browser so the next page is signed out. */
async function clearSession(): Promise<void> {
  if (!supabase) return;
  try {
    // `scope: 'local'` clears just this browser's storage without a network
    // round-trip, so nothing races the follow-up navigation.
    await supabase.auth.signOut({ scope: 'local' });
  } catch {
    // Session may already be gone; the redirect handles the rest.
  }
}

export async function signOut(): Promise<void> {
  await clearSession();
  setState({ status: 'signed-out', token: null });
}

/**
 * Requires an account: blocks the render until the session resolves and bounces
 * to `/sign-in` (remembering the current URL) when there is none.
 */
export function useRequireAuth(): AuthState {
  const auth = useAuth();
  useEffect(() => {
    if (auth.status !== 'signed-out') return;
    if (window.location.pathname.startsWith('/sign-in')) return;
    const next = window.location.pathname + window.location.search;
    window.location.assign(`/sign-in?${new URLSearchParams({ next }).toString()}`);
  }, [auth.status]);
  return auth;
}

/** True once the app is usable without a redirect risk (loading hidden). */
export function isReady(auth: AuthState): boolean {
  return auth.status === 'signed-in' || auth.status === 'disabled';
}
