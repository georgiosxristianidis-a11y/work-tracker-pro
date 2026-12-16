import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

const isValidUrl = supabaseUrl && supabaseUrl.startsWith('https://') && !supabaseUrl.includes('your-project');
const isValidKey = supabaseAnonKey && supabaseAnonKey.length > 20 && !supabaseAnonKey.includes('your-anon');

export const supabase = isValidUrl && isValidKey
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

// RLS policies key on auth.uid(); an anonymous session gives each install a
// stable user id without any signup flow. Session persists in localStorage.
export async function ensureAuth(): Promise<string | null> {
  if (!supabase) return null;
  const { data: { session } } = await supabase.auth.getSession();
  if (session) return session.user.id;
  const { data, error } = await supabase.auth.signInAnonymously();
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
  if (!supabase) return null;
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return null;
  return { isAnonymous: session.user.is_anonymous === true, email: session.user.email ?? null };
}

// linkIdentity keeps the current uid, so work_entries.user_id and device_links stay valid;
// the account just stops being anonymous. Returns an error message or null (then redirects).
export async function linkGoogleAccount(redirectTo: string): Promise<string | null> {
  if (!supabase) return 'Cloud sync is not configured';
  const uid = await ensureAuth();
  if (!uid) return 'Sign-in failed';
  const { error } = await supabase.auth.linkIdentity({
    provider: 'google',
    options: { redirectTo },
  });
  return error ? error.message : null;
}

// Switches this device to the uid already linked to the Google account (recovery on a new
// device). Local entries stay in IndexedDB and are merged by the next sync.
export async function signInWithGoogleAccount(redirectTo: string): Promise<string | null> {
  if (!supabase) return 'Cloud sync is not configured';
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo },
  });
  return error ? error.message : null;
}
