import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  isSupabaseConfigured,
  hasStoredSupabaseSession,
  hasAuthRedirectParams,
} from '../lib/supabase';
import { useTranslation } from './useTranslation';
import { db, parseEntryTimestamp } from '../lib/db';
import { AppSettings } from '../constants';

interface UseSupabaseSyncProps {
  settings: AppSettings;
  setSettings: React.Dispatch<React.SetStateAction<AppSettings>>;
  addToast: (msg: string, type?: 'info' | 'success' | 'error' | 'warning') => void;
  getDeviceId: () => string;
  onLocalChange?: () => Promise<void> | void;
}

const PENDING_DELETES_KEY = 'pendingDeletes';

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

function formatSyncError(rawErr: unknown, fallback: string): string {
  const err = (rawErr && typeof rawErr === 'object' ? rawErr : {}) as { message?: string; error_description?: string; code?: string };
  let errorMsg = err.message || err.error_description || (typeof rawErr === 'string' ? rawErr : fallback);
  if (errorMsg === 'Failed to fetch' || errorMsg.includes('fetch')) {
    errorMsg = 'Check your Supabase URL and network connection.';
  }
  if (err.code === '42P01') {
    errorMsg = 'Supabase table "work_entries" does not exist.';
  }
  return errorMsg;
}

export const useSupabaseSync = ({
  settings, setSettings, addToast, getDeviceId, onLocalChange
}: UseSupabaseSyncProps) => {
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'success' | 'error'>('idle');
  const [syncErrorMsg, setSyncErrorMsg] = useState<string>('');
  const [lastSynced, setLastSynced] = useState<string | null>(null);
  const isSyncingRef = useRef(false);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
      // no OAuth callback, no local entries or deletes): avoids loading both the
      // sync runner and Supabase SDK on LH/E2E/first visit.
      const hasLocalData = allEntries.length > 0 || pendingKeys.length > 0;
      const hasSession = hasStoredSupabaseSession(typeof localStorage !== 'undefined' ? localStorage : null);
      const hasOAuthCallback = typeof window !== 'undefined'
        && hasAuthRedirectParams(window.location.search, window.location.hash);
      if (silent && !hasLocalData && !hasSession && !hasOAuthCallback) {
        return;
      }

      const hasLocalChanges = pendingKeys.length > 0 || allEntries.some(e => prevSnapshot[e.date] !== e.hours);
      const quietPull = silent && !hasLocalChanges;

      if (!quietPull) setSyncStatus('syncing');

      const { executeCloudSync } = await import('../lib/cloud-sync-runner');
      const result = await executeCloudSync({
        allEntries,
        pendingBefore,
        deviceId: getDeviceId(),
        readPendingDeletesMap,
        withPendingLock,
      });
      if (!result) return;

      if (result.pulledChanges) {
        await onLocalChange?.();
      }

      setSyncErrorMsg('');
      if (quietPull && !result.pulledChanges) {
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
      const errMsg = formatSyncError(rawErr, 'Sync failed');
      console.warn('Sync warning:', errMsg);
      setSyncStatus('error');
      setSyncErrorMsg(errMsg);
      if (!silent) addToast(errMsg.length > 50 ? errMsg.substring(0, 50) + '...' : errMsg, 'error');
      resetStatusLater(5000);
    } finally {
      isSyncingRef.current = false;
    }
  }, [settings.strictOfflineMode, settings.language, addToast, getDeviceId, setSettings, cancelStatusReset, resetStatusLater, onLocalChange]);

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
      const { executeCloudRestore } = await import('../lib/cloud-sync-runner');
      const changedCount = await executeCloudRestore(getDeviceId(), readPendingDeletesMap, withPendingLock);
      if (changedCount === null) return null;

      setSyncStatus('success');
      setSyncErrorMsg('');
      resetStatusLater(2000);
      return changedCount;
    } catch (rawErr: unknown) {
      const errMsg = formatSyncError(rawErr, 'Restore failed');
      console.warn('Restore warning:', errMsg);
      setSyncStatus('error');
      setSyncErrorMsg(errMsg);
      addToast(errMsg.length > 50 ? errMsg.substring(0, 50) + '...' : errMsg, 'error');
      resetStatusLater(5000);
      return null;
    } finally {
      isSyncingRef.current = false;
    }
  }, [settings.strictOfflineMode, addToast, cancelStatusReset, resetStatusLater, getDeviceId]);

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
      const { executeCloudClear } = await import('../lib/cloud-sync-runner');
      await executeCloudClear(getDeviceId(), datesToTombstone);
    } catch (err: unknown) {
      console.warn('Cloud clear failed:', err instanceof Error ? err.message : err);
    }
  }, [settings.strictOfflineMode, queueCloudDeletes, getDeviceId]);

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
