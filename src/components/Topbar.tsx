import { useState, useEffect, Suspense } from 'react';
import { ChevronLeft, Eye, EyeOff } from 'lucide-react';
import { Logo } from './Logo';
import { useAppStore } from '../store/useAppStore';
import { lazyWithRetry } from './OfflineFallbackBoundary';

const OrbitalIndicator = lazyWithRetry(() =>
  import('./OrbitalIndicator').then((m) => ({ default: m.OrbitalIndicator }))
);

const Clock = () => {
  const [time, setTime] = useState(new Date());
  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);
  return (
    <span className="text-micro font-semibold text-[var(--t3)] tracking-wider tabular-nums">
      {time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
    </span>
  );
};

// True only while the service worker is installing a new app version.
function useAppUpdating() {
  const [isUpdating, setIsUpdating] = useState(false);
  useEffect(() => {
    const container = navigator.serviceWorker;
    if (!container) return;
    let registration: ServiceWorkerRegistration | null = null;
    let worker: ServiceWorker | null = null;
    let disposed = false;
    const onStateChange = () => {
      setIsUpdating(worker !== null && worker.state !== 'activated' && worker.state !== 'redundant');
    };
    const onUpdateFound = () => {
      worker?.removeEventListener('statechange', onStateChange);
      worker = registration?.installing ?? null;
      worker?.addEventListener('statechange', onStateChange);
      onStateChange();
    };
    // `ready` resolves once a version is already active, so a first install is not reported.
    void container.ready.then((ready) => {
      if (disposed) return;
      registration = ready;
      ready.addEventListener('updatefound', onUpdateFound);
      if (ready.installing) onUpdateFound();
    });
    return () => {
      disposed = true;
      registration?.removeEventListener('updatefound', onUpdateFound);
      worker?.removeEventListener('statechange', onStateChange);
    };
  }, []);
  return isUpdating;
}

interface TopbarProps {
  haptic: (amount: number) => void;
  syncStatus: string;
  lastSynced?: string | null;
  strictMode?: boolean;
  t: (key: string) => string;
}

export function Topbar({ haptic, syncStatus, lastSynced, strictMode, t }: TopbarProps) {
  const screen = useAppStore(s => s.screen);
  const setScreen = useAppStore(s => s.setScreen);
  const privacyMode = useAppStore(s => s.settings.privacyMode);
  const setSettings = useAppStore(s => s.setSettings);
  const isAppUpdating = useAppUpdating();

  const [isOnlineState, setIsOnlineState] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));

  useEffect(() => {
    const handleOnline = () => setIsOnlineState(true);
    const handleOffline = () => setIsOnlineState(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const isOnline = isOnlineState && !strictMode;
  const showSyncText = !isOnline || syncStatus === 'error';

  return (
    <div className="absolute top-0 left-0 right-0 h-[calc(56px+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] px-6 flex items-center justify-between shrink-0 z-[100] apple-glass-bar border-b border-[var(--b)]">
      <div className="flex items-center gap-2.5 min-w-0">
        {screen === 'total' && (
          <button
            aria-label={t('Go Back') || "Go Back"}
            onClick={() => {
              haptic(15);
              setScreen('home');
            }}
            className="w-8 h-8 -ml-1.5 flex items-center justify-center text-[var(--t1)] hover:bg-[var(--b)] rounded-full transition-colors shrink-0"
          >
            <ChevronLeft size={20} strokeWidth={2} />
          </button>
        )}
        <button 
          aria-label="Work Tracker Pro"
          onClick={() => { haptic(15); setScreen('home'); }}
          className="w-11 h-11 -ml-2 -mr-2 flex items-center justify-center group shrink-0"
        >
          <div
            aria-hidden="true"
            className="relative w-7 h-7 flex items-center justify-center text-[var(--t1)] transition-transform duration-150 ease-out group-active:scale-[0.88]"
          >
            <Logo className="w-full h-full" />
          </div>
        </button>
        <span className="w-1 h-1 rounded-full bg-[var(--t3)] opacity-40 shrink-0" aria-hidden="true" />
        <Clock />
      </div>
      
      <div className="flex items-center gap-2 shrink-0">
        {isAppUpdating && (
          <span role="status" aria-label={t('Updating application...')} title={t('Updating application...')} className="w-6 h-9 flex items-center justify-center">
            <span aria-hidden="true" className="w-4 h-4 border-2 border-[var(--t3)] border-t-[var(--a)] rounded-full animate-spin" />
          </span>
        )}
        <button
          onClick={() => {
            haptic(10);
            setSettings(s => ({ ...s, privacyMode: !s.privacyMode }));
          }}
          className="w-9 h-9 flex items-center justify-center rounded-full apple-glass-btn text-[var(--t2)] hover:text-[var(--t1)] transition-[color,transform] active:scale-92"
          aria-label={privacyMode ? (t('Show Earnings') || 'Show Earnings') : (t('Hide Earnings') || 'Hide Earnings')}
          title={privacyMode ? (t('Show Earnings') || 'Show Earnings') : (t('Hide Earnings') || 'Hide Earnings')}
        >
          {privacyMode ? <EyeOff size={16} strokeWidth={2} /> : <Eye size={16} strokeWidth={2} />}
        </button>

        <button
          type="button"
          onClick={() => { haptic(10); setScreen('settings'); }}
          aria-label={lastSynced ? `${t('synced')} ${lastSynced}` : t('online')}
          className={`h-9 min-w-9 flex items-center justify-center gap-1.5 rounded-full text-xs font-bold text-[var(--t2)] shrink-0 transition-[color,background-color,transform] active:scale-95 ${showSyncText ? 'px-3 apple-glass-pill' : ''}`}
        >
          {strictMode ? (
            <div className="w-1.5 h-1.5 rounded-full bg-[var(--danger)] opacity-70" />
          ) : syncStatus === 'syncing' ? (
            <Suspense fallback={<div className="w-1.5 h-1.5 rounded-full bg-[var(--green)] animate-pulse" />}>
              <OrbitalIndicator size={12} color="var(--green)" speed={1.8} interactive={false} />
            </Suspense>
          ) : syncStatus === 'error' ? (
            <div className="w-1.5 h-1.5 rounded-full bg-[var(--danger)] animate-pulse" />
          ) : !isOnline ? (
            <div className="w-1.5 h-1.5 rounded-full bg-[var(--t3)] opacity-60" />
          ) : (
            <div className="w-1.5 h-1.5 rounded-full bg-[var(--green)]" />
          )}
          {showSyncText && <span className="flex flex-col min-w-0">
            <span className="lowercase text-micro font-bold tracking-wider">{strictMode ? t('offline') : isOnline ? (syncStatus === 'syncing' ? t('syncing') : t('online')) : t('offline')}</span>
            {lastSynced && (
              <span className="text-micro font-semibold text-[var(--t3)] tabular-nums whitespace-nowrap">{t('synced')} {lastSynced}</span>
            )}
          </span>}
        </button>
      </div>
    </div>
  );
}
