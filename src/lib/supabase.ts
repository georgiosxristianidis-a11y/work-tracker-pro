import type { SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env?.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env?.VITE_SUPABASE_ANON_KEY || '';

const isValidUrl = supabaseUrl && supabaseUrl.startsWith('https://') && !supabaseUrl.includes('your-project');
const isValidKey = supabaseAnonKey && supabaseAnonKey.length > 20 && !supabaseAnonKey.includes('your-anon');

export const isSupabaseConfigured = Boolean(isValidUrl && isValidKey);

let clientPromise: Promise<SupabaseClient | null> | null = null;

// Lazily loads @supabase/supabase-js on first real cloud operation so the
// ~50 KB gzip SDK stays out of the critical initial entry bundle.
export function getSupabase(): Promise<SupabaseClient | null> {
  if (!isSupabaseConfigured) return Promise.resolve(null);
  if (!clientPromise) {
    clientPromise = import('@supabase/supabase-js')
      .then(({ createClient }) => createClient(supabaseUrl, supabaseAnonKey))
      .catch((err) => {
        clientPromise = null;
        throw err;
      });
  }
  return clientPromise;
}

export function getSupabaseStorageKey(url: string = isSupabaseConfigured ? supabaseUrl : ''): string | null {
  if (!url) return null;
  try {
    const projectRef = new URL(url).hostname.split('.')[0];
    return projectRef ? `sb-${projectRef}-auth-token` : null;
  } catch {
    return null;
  }
}

// Pure check for an existing Supabase Auth session in storage
// (default key format: sb-<project-ref>-auth-token) without loading the SDK.
export function hasStoredSupabaseSession(
  storage: Pick<Storage, 'getItem'> | null | undefined,
  storageKey: string | null = getSupabaseStorageKey()
): boolean {
  if (!storageKey || !storage) return false;
  try {
    return Boolean(storage.getItem(storageKey));
  } catch {
    return false;
  }
}

// Pure check for an incoming OAuth PKCE or implicit callback in URL parts
// so post-redirect session exchange runs immediately without idle deferral.
export function hasAuthRedirectParams(search: string, hash: string): boolean {
  const query = new URLSearchParams(search);
  const hashParams = new URLSearchParams(hash.replace(/^#/, ''));
  return Boolean(
    query.get('code') ||
    hashParams.get('access_token') ||
    hashParams.get('refresh_token')
  );
}

// RLS policies key on auth.uid(); an anonymous session gives each install a
// stable user id without any signup flow. Session persists in localStorage.
export async function ensureAuth(): Promise<string | null> {
  const client = await getSupabase();
  if (!client) return null;
  const { data: { session } } = await client.auth.getSession();
  if (session) return session.user.id;
  const { data, error } = await client.auth.signInAnonymously();
  if (error || !data.user) {
    console.warn('Anonymous sign-in failed:', error?.message);
    return null;
  }
  return data.user.id;
}

export interface AccountStatus {
  isAnonymous: boolean;
  email: string | null;
}

export async function getAccountStatus(): Promise<AccountStatus | null> {
  try {
    const client = await getSupabase();
    if (!client) return null;
    const { data: { session } } = await client.auth.getSession();
    if (!session) return null;
    return { isAnonymous: session.user.is_anonymous === true, email: session.user.email ?? null };
  } catch {
    return null;
  }
}

// linkIdentity keeps the current uid, so work_entries.user_id and device_links stay valid;
// the account just stops being anonymous. Returns an error message or null (then redirects).
export async function linkGoogleAccount(redirectTo: string): Promise<string | null> {
  try {
    const client = await getSupabase();
    if (!client) return 'Cloud sync is not configured';
    const uid = await ensureAuth();
    if (!uid) return 'Sign-in failed';
    const { error } = await client.auth.linkIdentity({
      provider: 'google',
      options: { redirectTo },
    });
    return error ? error.message : null;
  } catch (err) {
    return err instanceof Error ? err.message : 'Cloud sync unavailable';
  }
}

// Switches this device to the uid already linked to the Google account (recovery on a new
// device). Local entries stay in IndexedDB and are merged by the next sync.
export async function signInWithGoogleAccount(redirectTo: string): Promise<string | null> {
  try {
    const client = await getSupabase();
    if (!client) return 'Cloud sync is not configured';
    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo },
    });
    return error ? error.message : null;
  } catch (err) {
    return err instanceof Error ? err.message : 'Cloud sync unavailable';
  }
}
