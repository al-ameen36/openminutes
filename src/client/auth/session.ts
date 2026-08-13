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
    const config = await getAppConfig();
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

    supabase.auth.onAuthStateChange((_event, session) => {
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
    // transient network error just stays signed out so a refresh can recover.
    let valid = false;
    try {
      const { data, error } = await supabase.auth.getUser();
      if (!error && data.user) valid = true;
    } catch {
      setState({ status: 'signed-out', token: null });
      return;
    }
    if (!valid) {
      await clearSession();
      setState({ status: 'signed-out', token: null });
      return;
    }

    // Validated (> network confirms the token, refreshing it if expired):
    // re-read the session so we hold the fresh access token.
    const fresh = await supabase.auth.getSession();
    setState(sessionToState(fresh.data.session));
  } catch (err) {
    console.error('[auth] failed to initialize', err);
    setState({ status: 'disabled', token: null });
  }
}

/** Access token for API request headers; null until a session is live. */
export function getAccessToken(): string | null {
  return authState.status === 'signed-in' ? authState.token : null;
}

/**
 * The API layer calls this on `auth_required`/`auth_invalid` responses. Kills
 * the local session and bounces the user to the sign-in page, unless auth is
 * off or still loading (the failed request will be retried once signed-in).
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
