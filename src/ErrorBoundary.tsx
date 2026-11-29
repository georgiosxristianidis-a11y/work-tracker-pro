import React, { ErrorInfo, ReactNode } from 'react';
import { db } from './lib/db';

interface RawSnapshot { entries: unknown[]; settings?: unknown; syncOwnerId: string }

function readRawSnapshot(): Promise<RawSnapshot> {
  return new Promise((resolve) => {
    const empty: RawSnapshot = { entries: [], syncOwnerId: '' };
    if (typeof indexedDB === 'undefined') return resolve(empty);
    const timer = setTimeout(() => resolve(empty), 1500);
    const done = (val: RawSnapshot, conn?: IDBDatabase) => {
      clearTimeout(timer);
      try { conn?.close(); } catch { /* ignore */ }
      resolve(val);
    };
    try {
      const openReq = indexedDB.open('WorkTrackerProDB');
      openReq.onupgradeneeded = (ev) => { if (ev.oldVersion === 0) openReq.transaction?.abort(); };
      openReq.onerror = () => done(empty);
      openReq.onsuccess = () => {
        const conn = openReq.result;
        const stores = ['entries', 'settings'].filter((s) => conn.objectStoreNames.contains(s));
        if (stores.length === 0) return done(empty, conn);
        const tx = conn.transaction(stores, 'readonly');
        let entries: unknown[] = [];
        let settings: unknown;
        let syncOwnerId = '';
        if (stores.includes('entries')) {
          tx.objectStore('entries').getAll().onsuccess = (e) => {
            const res = (e.target as IDBRequest).result;
            if (Array.isArray(res)) entries = res;
          };
        }
        if (stores.includes('settings')) {
          tx.objectStore('settings').getAll().onsuccess = (e) => {
            for (const rec of ((e.target as IDBRequest).result as Array<{ key?: string; value?: unknown }>) ?? []) {
              if (rec?.key === 'settings') settings = rec.value;
              if (rec?.key === 'syncOwnerId' && typeof rec.value === 'string') syncOwnerId = rec.value;
            }
          };
        }
        tx.oncomplete = tx.onerror = tx.onabort = () => done({ entries, settings, syncOwnerId }, conn);
      };
    } catch { done(empty); }
  });
}

interface Props {
  children?: ReactNode;
}

interface State {
  hasError: boolean;
  error?: Error;
}

export class ErrorBoundary extends React.Component<Props, State> {
  props: Props;
  state: State;

  constructor(props: Props) {
    super(props);
    this.props = props;
    this.state = { hasError: false };
  }

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center p-6">
          <div className="bg-[var(--bg-1)] p-8 rounded-[32px] border border-[var(--b)] max-w-sm w-full shadow-2xl flex flex-col items-center text-center">
            <div className="w-16 h-16 bg-[var(--danger)]/10 text-[var(--danger)] rounded-full flex items-center justify-center mb-6">
              <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>
            </div>
            <h1 className="text-xl font-black text-[var(--t1)] uppercase tracking-widest mb-2">Something went wrong</h1>
            <p className="text-sm font-bold text-[var(--t3)] mb-8">
              We encountered an unexpected error. Please restart the app or reset your data if the issue persists.
            </p>
            <div className="flex flex-col gap-3 w-full">
              <button 
                onClick={() => window.location.reload()}
                className="w-full h-14 rounded-[16px] bg-[var(--a)] text-[var(--bg)] font-black uppercase tracking-widest text-xs flex items-center justify-center active:scale-95 transition-all"
              >
                Restart App
              </button>
              <button
                onClick={async () => {
                  const snap = await readRawSnapshot();
                  const payload = { version: 1 as const, exportedAt: Date.now(), entries: snap.entries, ...(snap.settings && typeof snap.settings === 'object' ? { settings: snap.settings } : {}) };
                  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
                  const a = Object.assign(document.createElement('a'), { href: url, download: `work-tracker-backup-${new Date().toISOString().slice(0, 10)}.json` });
                  document.body.appendChild(a);
                  a.click();
                  a.remove();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}
                className="w-full h-14 rounded-[16px] bg-[var(--bg)] text-[var(--t1)] border border-[var(--b)] font-black uppercase tracking-widest text-xs flex items-center justify-center active:scale-95 transition-all"
              >
                Download Data (JSON)
              </button>
              <button 
                onClick={async () => {
                  if (!confirm('This will wipe all local data. Are you sure?')) return;
                  const { syncOwnerId } = await readRawSnapshot();
                  const preserved = Object.entries(localStorage).filter(([k]) => k.startsWith('sb-') || k === 'device_id');
                  localStorage.clear();
                  preserved.forEach(([k, v]) => localStorage.setItem(k, v));
                  await new Promise<void>((res) => {
                    const t = setTimeout(res, 1500);
                    const req = indexedDB.deleteDatabase('WorkTrackerProDB');
                    req.onsuccess = req.onerror = req.onblocked = () => { clearTimeout(t); res(); };
                  });
                  if (syncOwnerId) {
                    try { await db.init(); await db.setSetting('syncOwnerId', syncOwnerId); } catch { /* ignore */ }
                  }
                  window.location.reload();
                }}
                className="w-full h-14 rounded-[16px] bg-transparent text-[var(--danger)] border border-[var(--danger)]/20 font-black uppercase tracking-widest text-xs flex items-center justify-center active:scale-95 transition-all"
              >
                Reset App Data
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
} 
