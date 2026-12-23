import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  isSupabaseConfigured,
  getSupabase,
  ensureAuth,
  hasStoredSupabaseSession,
  hasAuthRedirectParams,
} from '../lib/supabase';
import { useTranslation } from './useTranslation';
import { db, Entry, RawCloudEntryRow, parseEntryTimestamp, toTombstoneRow, toWorkEntryRow } from '../lib/db';
import { reconcileCloudEntries } from '../lib/device-pairing';
import { AppSettings } from '../constants';

interface UseSupabaseSyncProps {
  settings: AppSettings;
  setSettings: React.Dispatch<React.SetStateAction<AppSettings>>;
  addToast: (msg: string, type?: 'info' | 'success' | 'error' | 'warning') => void;
  getDeviceId: () => string;
  onLocalChange?: () => Promise<void> | void;
}

const PENDING_DELETES_KEY = 'pendingDeletes';
const UPSERT_CHUNK_SIZE = 100;

let pendingQueue: Promise<unknown> = Promise.resolve();
const withPendingLock = <T,>(fn: () => Promise<T>): Promise<T> => {
  const run = pendingQueue.then(fn);
  pendingQueue = run.catch(() => undefined);
  return run;
};

export async function readPendingDeletesMap(): Promise<Record<string, number>> {
  const raw = await db.getSetting<unknown>(PENDING_DELETES_KEY, {});
  if (!raw || typeof raw !== 'object') return {};
  if (Array.isArray(raw)) {
    const now = Date.now();
    const migrated: Record<string, number> = {};
    for (const d of raw) {
      if (typeof d === 'string') migrated[d] = now;
    }
    return migrated;
  }
  const clean: Record<string, number> = {};
  for (const [date, ts] of Object.entries(raw as Record<string, unknown>)) {
    const parsed = parseEntryTimestamp(ts);
    if (parsed !== undefined) clean[date] = parsed;
  }
  return clean;
}

// The server re-parents links when an owner device pairs into another group, so the cached
// syncOwnerId can go stale. Trust device_links when it has a row for this session; otherwise
// (no link, network error) keep the cached value as before.
async function resolveSyncOwnerId(userId: string): Promise<string> {
  // After signing in to another account (recovery on a new device) the cached owner belongs to
  // the previous uid: drop it so device_links or the new uid decide. Installs without the marker
  // keep their cache.
  const cachedFor = await db.getSetting<string>('syncOwnerAuthUid', '');
  if (cachedFor !== userId) {
    if (cachedFor) await db.setSetting('syncOwnerId', '');
    await db.setSetting('syncOwnerAuthUid', userId);
  }
  const cached = await db.getSetting<string>('syncOwnerId', '');
  const client = await getSupabase();
  if (!client) return cached || userId;
  const { data, error } = await client
    .from('device_links')
    .select('owner_uid')
    .eq('member_uid', userId)
    .maybeSingle();
  const linkedOwner = !error && data && typeof data.owner_uid === 'string' ? data.owner_uid : '';
  if (linkedOwner && linkedOwner !== cached) {
    await db.setSetting('syncOwnerId', linkedOwner);
    return linkedOwner;
  }
  return cached || userId;
}

// A failed OAuth redirect (link or sign-in) comes back with error_code in the query or hash.
// Read it at module load, before the Supabase client's async init, then strip the params.
function takeAuthRedirectErrorCode(): string | null {
  const query = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const code = query.get('error_code') || hash.get('error_code') || query.get('error') || hash.get('error');
  if (!code) return null;
  window.history.replaceState(null, '', window.location.pathname);
  return code;
}

let authRedirectErrorCode = takeAuthRedirectErrorCode();

const isMissingDeletedAtCol = (err: { code?: string; message?: string } | null | undefined): boolean =>
  Boolean(err && (err.code === 'PGRST204' || err.code === '42703' || err.message?.includes('deleted_at')));

export const useSupabaseSync = ({
  settings, setSettings, addToast, getDeviceId, onLocalChange
}: UseSupabaseSyncProps) => {
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'success' | 'error'>('idle');
  const [syncErrorMsg, setSyncErrorMsg] = useState<string>('');
  const [lastSynced, setLastSynced] = useState<string | null>(null);
  const isSyncingRef = useRef(false);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The status timer only drives the UI badge; the sync lock is released in `finally`.
  const cancelStatusReset = useCallback(() => {
    if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    statusTimerRef.current = null;
  }, []);

  const resetStatusLater = useCallback((ms: number) => {
    cancelStatusReset();
    statusTimerRef.current = setTimeout(() => setSyncStatus('idle'), ms);
  }, [cancelStatusReset]);

  useEffect(() => cancelStatusReset, [cancelStatusReset]);

  const t = useTranslation(settings.language);
  useEffect(() => {
    const code = authRedirectErrorCode;
    authRedirectErrorCode = null;
    if (code === 'identity_already_exists') {
      addToast(t('This Google account is already linked. Use "Sign in with Google" in Settings.'), 'warning');
    } else if (code) {
      addToast(`${t('Google sign-in failed')}: ${code}`, 'error');
    }
  }, [addToast, t]);

  const pushCloudMutations = useCallback(async (
    userId: string,
    deviceId: string,
    entriesToUpload: Entry[],
    clearDeletedAtDates: Set<string>,
    tombstonesToUpload: Array<{ date: string; deletedAtMs: number }>
  ) => {
    const client = await getSupabase();
    if (!client) return;

    if (entriesToUpload.length > 0) {
      for (let i = 0; i < entriesToUpload.length; i += UPSERT_CHUNK_SIZE) {
        const batch = entriesToUpload.slice(i, i + UPSERT_CHUNK_SIZE);
        const rows = batch.map(e => toWorkEntryRow(e, userId, deviceId, Date.now(), clearDeletedAtDates.has(e.date)));
        const { error } = await client.from('work_entries').upsert(rows, { onConflict: 'user_id,date' });
        if (error) {
          if (isMissingDeletedAtCol(error)) {
            const legacyRows = batch.map(e => toWorkEntryRow(e, userId, deviceId));
            const { error: retryErr } = await client.from('work_entries').upsert(legacyRows, { onConflict: 'user_id,date' });
            if (retryErr) throw retryErr;
          } else {
            throw error;
          }
        }
      }
    }

    if (tombstonesToUpload.length > 0) {
      for (let i = 0; i < tombstonesToUpload.length; i += UPSERT_CHUNK_SIZE) {
        const batch = tombstonesToUpload.slice(i, i + UPSERT_CHUNK_SIZE);
        const rows = batch.map(t => toTombstoneRow(t.date, userId, deviceId, t.deletedAtMs));
        const { error } = await client.from('work_entries').upsert(rows, { onConflict: 'user_id,date' });
        if (error) {
          if (isMissingDeletedAtCol(error)) {
            const { error: delErr } = await client
              .from('work_entries')
              .delete()
              .eq('user_id', userId)
              .in('date', batch.map(t => t.date));
            if (delErr) throw delErr;
          } else {
            throw error;
          }
        }
      }
    }
  }, []);

  const syncWithSupabaseAction = useCallback(async (opts?: { silent?: boolean }) => {
    const silent = opts?.silent ?? false;
    if (settings.strictOfflineMode) {
      if (!silent) addToast('Sync disabled by Strict Offline Mode', 'warning');
      return;
    }
    if (!isSupabaseConfigured) {
      if (!silent) addToast('Supabase credentials missing in .env', 'error');
      return;
    }
    if (silent && !navigator.onLine) return;

    if (isSyncingRef.current) return;
    isSyncingRef.current = true;
    cancelStatusReset();

    try {
      const allEntries = await db.getAllEntries();
      const prevSnapshot = await db.getSetting<Record<string, number>>('syncSnapshot', {});
      const pendingBefore = await readPendingDeletesMap();
      const pendingKeys = Object.keys(pendingBefore);

      // Skip silent boot sync on a brand-new empty install (no stored session,
      // no OAuth callback, no local entries or deletes): avoids loading the
      // Supabase chunk and minting junk anonymous accounts on LH/E2E/first visit.
      const hasLocalData = allEntries.length > 0 || pendingKeys.length > 0;
      const hasSession = hasStoredSupabaseSession(typeof localStorage !== 'undefined' ? localStorage : null);
      const hasOAuthCallback = typeof window !== 'undefined'
        && hasAuthRedirectParams(window.location.search, window.location.hash);
      if (silent && !hasLocalData && !hasSession && !hasOAuthCallback) {
        return;
      }

      // Background syncs always pull: edits made on another device must reach this one
      // even when nothing changed locally. Without local changes the pull stays quiet
      // (no badge flicker) unless it actually brings new data.
      const hasLocalChanges = pendingKeys.length > 0 || allEntries.some(e => prevSnapshot[e.date] !== e.hours);
      const quietPull = silent && !hasLocalChanges;

      if (!quietPull) setSyncStatus('syncing');

      const client = await getSupabase();
      if (!client) return;
      const userId = await ensureAuth();
      if (!userId) throw new Error('Could not establish a Supabase session.');
      const syncOwnerId = await resolveSyncOwnerId(userId);
      const device_id = getDeviceId();

      const { data: cloudData, error: fetchErr } = await client
        .from('work_entries')
        .select('*')
        .eq('user_id', syncOwnerId);
      if (fetchErr) throw fetchErr;

      const cloudRows = (cloudData as RawCloudEntryRow[] | null) ?? [];
      const plan = reconcileCloudEntries(allEntries, pendingBefore, cloudRows);

      if (plan.datesToDeleteLocally.length > 0) {
        await db.deleteMany(plan.datesToDeleteLocally);
      }
      if (plan.entriesToSaveLocally.length > 0) {
        await db.saveMany(plan.entriesToSaveLocally);
      }

      await pushCloudMutations(
        syncOwnerId,
        device_id,
        plan.entriesToUpload,
        plan.clearDeletedAtDates,
        plan.tombstonesToUpload
      );

      await withPendingLock(async () => {
        const latestPending = await readPendingDeletesMap();
        const latestLocal = await db.getAllEntries();
        const latestMap = new Map(latestLocal.map(e => [e.date, e] as const));
        const keptPending: Record<string, number> = {};

        for (const [d, ts] of Object.entries(latestPending)) {
          const wasHandled = pendingBefore[d] !== undefined && pendingBefore[d] === ts;
          const loc = latestMap.get(d);
          if (!wasHandled && (!loc || (parseEntryTimestamp(loc.updated_at) ?? 0) < ts)) {
            keptPending[d] = ts;
          }
        }

        const finalSnapshot: Record<string, number> = {};
        for (const e of latestLocal) finalSnapshot[e.date] = e.hours;
        await db.setSetting(PENDING_DELETES_KEY, keptPending);
        await db.setSetting('syncSnapshot', finalSnapshot);
      });

      const pulledChanges = plan.datesToDeleteLocally.length > 0 || plan.entriesToSaveLocally.length > 0;
      if (pulledChanges) {
        await onLocalChange?.();
      }

      setSyncErrorMsg('');
      if (quietPull && !pulledChanges) {
        // Nothing moved in either direction: keep the badge as it is, but a previous
        // error is resolved now.
        setSyncStatus(s => (s === 'error' ? 'idle' : s));
      } else {
        setSyncStatus('success');
        resetStatusLater(2000);
      }
      const now = new Date().toLocaleString(settings.language === 'ENG' ? 'en-US' : settings.language === 'RUS' ? 'ru-RU' : 'el-GR', { 
        month: 'short', 
        day: 'numeric', 
        hour: '2-digit', 
        minute: '2-digit' 
      });
      setLastSynced(now);
      setSettings(s => ({ ...s, lastSync: now }));

    } catch (rawErr: unknown) {
      const err = (rawErr && typeof rawErr === 'object' ? rawErr : {}) as { message?: string; error_description?: string; code?: string };
      const errStr = rawErr ? JSON.stringify(rawErr) : 'Unknown error';
      console.warn('Sync warning:', err.message || errStr);
      setSyncStatus('error');
      let errorMsg = err.message || err.error_description || (typeof rawErr === 'string' ? rawErr : 'Sync failed');
      
      if (errorMsg === 'Failed to fetch' || errorMsg.includes('fetch')) {
        errorMsg = 'Check your Supabase URL and network connection.';
      }
      if (err.code === '42P01') {
        errorMsg = 'Supabase table "work_entries" does not exist.';
      }
      
      setSyncErrorMsg(errorMsg);
      if (!silent) addToast(errorMsg.length > 50 ? errorMsg.substring(0, 50) + '...' : errorMsg, 'error');
      resetStatusLater(5000);
    } finally {
      isSyncingRef.current = false;
    }
  }, [settings.strictOfflineMode, settings.language, addToast, getDeviceId, setSettings, cancelStatusReset, resetStatusLater, pushCloudMutations, onLocalChange]);

  // Manual restore: reconciles cloud rows against local state and tombstones using
  // causal LWW timestamps (updated_at / deleted_at) so newer remote edits apply
  // and deleted shifts never resurrect.
  const restoreFromCloudAction = useCallback(async (): Promise<number | null> => {
    if (settings.strictOfflineMode) {
      addToast('Sync disabled by Strict Offline Mode', 'warning');
      return null;
    }
    if (!isSupabaseConfigured) {
      addToast('Supabase credentials missing in .env', 'error');
      return null;
    }
    if (isSyncingRef.current) return null;
    isSyncingRef.current = true;
    cancelStatusReset();
    setSyncStatus('syncing');

    try {
      const client = await getSupabase();
      if (!client) return null;
      const userId = await ensureAuth();
      if (!userId) throw new Error('Could not establish a Supabase session.');
      const syncOwnerId = await resolveSyncOwnerId(userId);

      const { data, error } = await client
        .from('work_entries')
        .select('*')
        .eq('user_id', syncOwnerId);
      if (error) throw error;

      const localEntries = await db.getAllEntries();
      const pendingBefore = await readPendingDeletesMap();
      const rows = (data as RawCloudEntryRow[] | null) ?? [];
      const plan = reconcileCloudEntries(localEntries, pendingBefore, rows);

      if (plan.datesToDeleteLocally.length > 0) {
        await db.deleteMany(plan.datesToDeleteLocally);
      }
      if (plan.entriesToSaveLocally.length > 0) {
        await db.saveMany(plan.entriesToSaveLocally);
      }

      if (plan.tombstonesToUpload.length > 0) {
        await pushCloudMutations(syncOwnerId, getDeviceId(), [], new Set(), plan.tombstonesToUpload);
      }
      if (plan.tombstonesToUpload.length > 0 || plan.entriesToSaveLocally.length > 0) {
        await withPendingLock(async () => {
          const latestPending = await readPendingDeletesMap();
          let changed = false;
          for (const d of [...plan.tombstonesToUpload.map(t => t.date), ...plan.entriesToSaveLocally.map(e => e.date)]) {
            if (latestPending[d] !== undefined && latestPending[d] === pendingBefore[d]) {
              delete latestPending[d];
              changed = true;
            }
          }
          if (changed) await db.setSetting(PENDING_DELETES_KEY, latestPending);
        });
      }

      // Restored rows now match the cloud: record them so the next background
      // sync does not count them as local edits. Local edits newer than the cloud
      // are not uploaded by restore, so they keep their previous snapshot value.
      const prevSnapshot = await db.getSetting<Record<string, number>>('syncSnapshot', {});
      const notUploaded = new Set(plan.entriesToUpload.map(e => e.date));
      const restoredSnapshot: Record<string, number> = {};
      for (const e of await db.getAllEntries()) {
        if (!notUploaded.has(e.date)) restoredSnapshot[e.date] = e.hours;
        else if (prevSnapshot[e.date] !== undefined) restoredSnapshot[e.date] = prevSnapshot[e.date];
      }
      await db.setSetting('syncSnapshot', restoredSnapshot);

      const changedCount = plan.entriesToSaveLocally.length + plan.datesToDeleteLocally.length;

      setSyncStatus('success');
      setSyncErrorMsg('');
      resetStatusLater(2000);
      return changedCount;

    } catch (rawErr: unknown) {
      const err = (rawErr && typeof rawErr === 'object' ? rawErr : {}) as { message?: string; error_description?: string; code?: string };
      const errStr = rawErr ? JSON.stringify(rawErr) : 'Unknown error';
      console.warn('Restore warning:', err.message || errStr);
      setSyncStatus('error');
      let errorMsg = err.message || err.error_description || (typeof rawErr === 'string' ? rawErr : 'Restore failed');

      if (errorMsg === 'Failed to fetch' || errorMsg.includes('fetch')) {
        errorMsg = 'Check your Supabase URL and network connection.';
      }
      if (err.code === '42P01') {
        errorMsg = 'Supabase table "work_entries" does not exist.';
      }

      setSyncErrorMsg(errorMsg);
      addToast(errorMsg.length > 50 ? errorMsg.substring(0, 50) + '...' : errorMsg, 'error');
      resetStatusLater(5000);
      return null;
    } finally {
      isSyncingRef.current = false;
    }
  }, [settings.strictOfflineMode, addToast, cancelStatusReset, resetStatusLater, getDeviceId, pushCloudMutations]);

  // Persists deletion timestamps locally first (offline-safe), then next background
  // or manual sync pushes server-side deleted_at tombstones so no device resurrects them.
  const queueCloudDeletes = useCallback(async (dates: string[], deletedAtMs = Date.now()) => {
    if (dates.length === 0) return;
    try {
      await withPendingLock(async () => {
        const cur = await readPendingDeletesMap();
        for (const d of dates) {
          if (d) cur[d] = Math.max(cur[d] || 0, deletedAtMs);
        }
        await db.setSetting(PENDING_DELETES_KEY, cur);
      });
    } catch (err: unknown) {
      console.warn('Pending delete save failed:', err);
    }
  }, []);

  const clearPendingDeletes = useCallback(async (dates: string[]) => {
    if (dates.length === 0) return;
    try {
      await withPendingLock(async () => {
        const cur = await readPendingDeletesMap();
        let changed = false;
        for (const d of dates) {
          if (cur[d] !== undefined) {
            delete cur[d];
            changed = true;
          }
        }
        if (changed) await db.setSetting(PENDING_DELETES_KEY, cur);
      });
    } catch (err: unknown) {
      console.warn('Pending delete cleanup failed:', err);
    }
  }, []);

  const deleteEntryFromCloud = useCallback(async (date: string) => {
    await queueCloudDeletes([date]);
  }, [queueCloudDeletes]);

  const clearCloudData = useCallback(async (datesToTombstone: string[] = []) => {
    if (datesToTombstone.length > 0) {
      await queueCloudDeletes(datesToTombstone);
    }
    if (!isSupabaseConfigured || settings.strictOfflineMode || !navigator.onLine) return;
    try {
      const userId = await ensureAuth();
      if (!userId) return;
      const syncOwnerId = await resolveSyncOwnerId(userId);
      if (datesToTombstone.length > 0) {
        const nowMs = Date.now();
        await pushCloudMutations(
          syncOwnerId,
          getDeviceId(),
          [],
          new Set(),
          datesToTombstone.map(date => ({ date, deletedAtMs: nowMs }))
        );
      }
    } catch (err: unknown) {
      console.warn('Cloud clear failed:', err instanceof Error ? err.message : err);
    }
  }, [settings.strictOfflineMode, queueCloudDeletes, pushCloudMutations, getDeviceId]);

  return {
    syncStatus,
    syncErrorMsg,
    lastSynced,
    syncWithSupabaseAction,
    restoreFromCloudAction,
    deleteEntryFromCloud,
    queueCloudDeletes,
    clearPendingDeletes,
    clearCloudData
  };
};
