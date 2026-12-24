/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, Suspense, useCallback, useMemo } from 'react';
import { isSupabaseConfigured, hasAuthRedirectParams } from './lib/supabase';
import { db, Entry } from './lib/db';
import { HomeScreen } from './components/HomeScreen';
import { useSupabaseSync } from './hooks/useSupabaseSync';
import { useAiInsight } from './hooks/useAiInsight';
import { useTrends, type ChartPeriod } from './hooks/useTrends';
import { useQuickFill } from './hooks/useQuickFill';
import { useTranslation } from './hooks/useTranslation';
import { useToast } from './hooks/useToast';
import { usePowerSave } from './hooks/usePowerSave';
import { useAppStore } from './store/useAppStore';
import { useShallow } from 'zustand/react/shallow';
import { Topbar } from './components/Topbar';
import { Navigation } from './components/Navigation';
import { useDoubleTap } from './hooks/useDoubleTap';
import { Toasts, ToastMessage } from './components/Toasts';
import { useDevicePairing } from './hooks/useDevicePairing';
import { OfflineFallbackBoundary, lazyWithRetry } from './components/OfflineFallbackBoundary';
import { MONTH_NAMES, MONTH_NAMES_RUS, MONTH_NAMES_GR, AppSettings } from './constants';

const AnalyticsScreen = lazyWithRetry(() => import('./components/AnalyticsScreen').then(m => ({ default: m.AnalyticsScreen })));
const TotalScreen = lazyWithRetry(() => import('./components/TotalScreen').then(m => ({ default: m.TotalScreen })));
const CalendarScreen = lazyWithRetry(() => import('./components/CalendarScreen').then(m => ({ default: m.CalendarScreen })));
const SettingsScreen = lazyWithRetry(() => import('./components/SettingsScreen').then(m => ({ default: m.SettingsScreen })));
const FinancialDashboardView = lazyWithRetry(() => import('./components/financial-dashboard/FinancialDashboardView').then(m => ({ default: m.FinancialDashboardView })));
const QuickFillModal = lazyWithRetry(() => import('./components/QuickFillModal').then(m => ({ default: m.QuickFillModal })));
const EditorModal = lazyWithRetry(() => import('./components/EditorModal').then(m => ({ default: m.EditorModal })));
const DevicePairModal = lazyWithRetry(() => import('./components/DevicePairModal').then(m => ({ default: m.DevicePairModal })));
const SecondaryMotionConfig = lazyWithRetry(() => import('./components/SecondaryMotionConfig').then(m => ({ default: m.SecondaryMotionConfig })));

// --- Utilities ---
const haptic = (pattern: number | number[] = 30, enabled = true) => {
  if (enabled && typeof navigator !== 'undefined' && navigator.vibrate) {
    navigator.vibrate(pattern);
  }
};

const getDeviceId = () => {
  let id = localStorage.getItem('device_id');
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem('device_id', id);
  }
  return id;
};

// --- Main App Component ---
export default function App() {
  const { 
    screen, setScreen, 
    viewDate, setViewDate,
    entries,
    allEntries,
    yearEntries,
    settings, setSettings,
    isLoading, setIsLoading,
    setEditorDate,
    loadSettings, loadEntries,
    saveEntry: storeSaveEntry,
    saveMany: storeSaveMany,
    deleteEntry: storeDeleteEntry,
    clearAllData: storeClearAll
  } = useAppStore(
    useShallow(s => ({
      screen: s.screen,
      setScreen: s.setScreen,
      viewDate: s.viewDate,
      setViewDate: s.setViewDate,
      entries: s.entries,
      allEntries: s.allEntries,
      yearEntries: s.yearEntries,
      settings: s.settings,
      setSettings: s.setSettings,
      isLoading: s.isLoading,
      setIsLoading: s.setIsLoading,
      setEditorDate: s.setEditorDate,
      loadSettings: s.loadSettings,
      loadEntries: s.loadEntries,
      saveEntry: s.saveEntry,
      saveMany: s.saveMany,
      deleteEntry: s.deleteEntry,
      clearAllData: s.clearAllData
    }))
  );

  const [chartPeriod, setChartPeriod] = useState<ChartPeriod>(6);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const isEditorOpen = useAppStore(s => s.editorDate !== null);
  const [openedModals, setOpenedModals] = useState({ qf: false, ed: false, pair: false });
  const deviceId = useMemo(() => getDeviceId(), []);
  const lastLoadedMonthRef = useRef('');

  const { isPowerSaveMode } = usePowerSave(settings);

  const { toasts, addToast, removeToast } = useToast();
  const [excludeSundays, setExcludeSundays] = useState(true);

  const curSym = settings.currency === 'RUB' ? '₽' : '€';
  
  const h = useCallback((pattern: number | number[] = 30) => haptic(pattern, settings.hapticEnabled), [settings.hapticEnabled]);

  const t = useTranslation(settings.language);

  // --- Initialization ---
  useEffect(() => {
    const init = async () => {
      try {
        await db.init();

        // Request persistent storage to prevent iOS Safari / WebKit from
        // evicting IndexedDB after 7 days of inactivity (ITP policy).
        // The call is fire-and-forget: a rejection or `false` is harmless —
        // the app continues in best-effort storage mode.
        navigator.storage?.persist().catch(() => {});

        // Migrate from old version
        const migratedCount = await migrateFromLocalStorage();
        if (migratedCount > 0) {
          addToast(`Migrated ${migratedCount} entries`, 'success');
        }

        await Promise.all([loadSettings(), loadEntries()]);
        const bootDate = useAppStore.getState().viewDate;
        lastLoadedMonthRef.current = `${bootDate.getFullYear()}-${bootDate.getMonth()}`;

        setIsAuthReady(true);
      } catch (err) {
        console.error('Init failed:', err);
        addToast('Local storage is unavailable. Data will not be saved.', 'error');
      } finally {
        setIsLoading(false);
      }
    };

  const migrateFromLocalStorage = async () => {
    try {
      if (typeof window !== 'undefined' && localStorage.getItem('ls_migrated') === 'true') {
        return 0;
      }
      const done = await db.getSetting('ls_migrated', false);
      if (done) return 0;

      const toMigrate: Entry[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && /^\d{4}-\d{2}-\d{2}$/.test(key)) {
          const hours = parseFloat(localStorage.getItem(key) || '0');
          if (hours > 0) toMigrate.push({ date: key, hours, month: key.slice(0, 7) });
        }
      }
      const count = toMigrate.length;
      if (count > 0) {
        await storeSaveMany(toMigrate);
      }
      localStorage.setItem('ls_migrated', 'true');
      await db.setSetting('ls_migrated', true);
      return count;
    } catch (err) {
      console.error('Migration from localStorage failed:', err);
      addToast('Migration failed. Data preserved in localStorage.', 'error');
      return 0;
    }
  };

    init();
  }, [addToast, loadEntries, loadSettings, setIsLoading, storeSaveMany]);

  useEffect(() => {
    document.documentElement.dataset.powerSave = isPowerSaveMode ? 'true' : 'false';
  }, [isPowerSaveMode]);

  useEffect(() => {
    const theme = settings.theme || 'dark';
    if (document.documentElement.className !== theme) {
      document.documentElement.className = theme;
    }
    const themeColors: Record<'light' | 'dark' | 'indigo', string> = {
      light: '#f4f1ea',
      dark: '#0a0a0f',
      indigo: '#0d0f1e',
    };
    const metaThemeColor = document.querySelector('meta[name="theme-color"]');
    if (metaThemeColor) {
      metaThemeColor.setAttribute('content', themeColors[theme] || '#0a0a0f');
    }
  }, [settings.theme]);

  useEffect(() => {
    if (!isAuthReady) return;
    const key = `${viewDate.getFullYear()}-${viewDate.getMonth()}`;
    if (lastLoadedMonthRef.current !== key) {
      lastLoadedMonthRef.current = key;
      loadEntries();
    }
  }, [viewDate, isAuthReady, loadEntries]);

  // Idle cache warmup: prefetch common tracker modals without parsing heavy QR scanner on boot
  useEffect(() => {
    if (!isAuthReady || typeof window === 'undefined') return;
    const timer = setTimeout(() => {
      if (navigator.onLine) {
        import('./components/QuickFillModal').catch(() => {});
        import('./components/EditorModal').catch(() => {});
        import('./components/AnalyticsScreen').catch(() => {});
      }
    }, 4000);
    return () => clearTimeout(timer);
  }, [isAuthReady]);

  const { calcEarnings, totalEarned, totalHours, goalPct, chartData, availableMonths } = useTrends(
    entries,
    allEntries,
    settings,
    viewDate,
    chartPeriod
  );

  const { syncStatus, syncErrorMsg, lastSynced, syncWithSupabaseAction, restoreFromCloudAction, queueCloudDeletes, clearPendingDeletes, clearCloudData } = useSupabaseSync({
    settings,
    setSettings,
    addToast,
    getDeviceId,
    onLocalChange: loadEntries,
  });

  const restoreFromCloud = useCallback(async () => {
    const restored = await restoreFromCloudAction();
    if (restored === null) return; // ran into an error or was blocked — already toasted
    if (restored > 0) {
      await loadEntries();
      addToast(`${t('Entries restored')}: ${restored}`, 'success');
    } else {
      addToast(t('Nothing to restore'), 'info');
    }
  }, [restoreFromCloudAction, loadEntries, addToast, t]);

  // Debounced silent sync after local writes: batches rapid edits (editor
  // autosave fires every 600ms) into one upsert ≥10s after the last change.
  const bgSyncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleBackgroundSync = useCallback(() => {
    if (bgSyncTimer.current) clearTimeout(bgSyncTimer.current);
    bgSyncTimer.current = setTimeout(() => syncWithSupabaseAction({ silent: true }), 10000);
  }, [syncWithSupabaseAction]);

  // Auto-sync polling interval
  useEffect(() => {
    if (settings.strictOfflineMode || !isSupabaseConfigured) return;

    // 5 mins normally, 30 mins in power save mode
    const intervalMs = isPowerSaveMode ? 30 * 60 * 1000 : 5 * 60 * 1000;

    const timer = setInterval(() => {
      syncWithSupabaseAction({ silent: true });
    }, intervalMs);

    return () => clearInterval(timer);
  }, [isPowerSaveMode, settings.strictOfflineMode, syncWithSupabaseAction]);

  // Pull fresh data when the app starts, returns to the foreground or regains the
  // network; when it goes to the background, flush a queued push right away so an
  // edit made on the phone does not stay stuck on the device.
  const syncActionRef = useRef(syncWithSupabaseAction);
  useEffect(() => {
    syncActionRef.current = syncWithSupabaseAction;
  }, [syncWithSupabaseAction]);

  useEffect(() => {
    if (!isAuthReady || settings.strictOfflineMode || !isSupabaseConfigured) return;

    const runSyncNow = () => {
      if (bgSyncTimer.current) {
        clearTimeout(bgSyncTimer.current);
        bgSyncTimer.current = null;
      }
      syncActionRef.current({ silent: true });
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' || bgSyncTimer.current) runSyncNow();
    };

    let idleHandle: number | null = null;
    let bootTimer: ReturnType<typeof setTimeout> | null = null;
    if (typeof window !== 'undefined' && hasAuthRedirectParams(window.location.search, window.location.hash)) {
      runSyncNow();
    } else if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      idleHandle = window.requestIdleCallback(() => {
        idleHandle = null;
        runSyncNow();
      }, { timeout: 2000 });
    } else {
      bootTimer = setTimeout(() => {
        bootTimer = null;
        runSyncNow();
      }, 1500);
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', runSyncNow);
    return () => {
      if (idleHandle !== null && typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
        window.cancelIdleCallback(idleHandle);
      }
      if (bootTimer !== null) clearTimeout(bootTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', runSyncNow);
    };
  }, [isAuthReady, settings.strictOfflineMode]);

  const { aiInsight, setAiInsight, isAiLoading, generateAiInsight, aiLangOverride, setAiLangOverride } = useAiInsight(settings, addToast);

  const getMonthName = useCallback((date: Date) => {
    const m = date.getMonth();
    if (settings.language === 'RUS') return MONTH_NAMES_RUS[m];
    if (settings.language === 'GR') return MONTH_NAMES_GR[m];
    return MONTH_NAMES[m];
  }, [settings.language]);

  // --- Actions ---
  const saveEntry = useCallback(async (date: string, hours: number) => {
    h(20);
    try {
      await storeSaveEntry(date, hours);
      await clearPendingDeletes([date]);
      scheduleBackgroundSync();
    } catch {
      addToast(t('Failed to save entry'), 'error');
    }
  }, [h, storeSaveEntry, clearPendingDeletes, scheduleBackgroundSync, addToast, t]);

  const saveMultipleEntries = useCallback(async (dates: string[], hours: number) => {
    h([20, 20]);
    try {
      await storeSaveMany(dates.map(date => ({ date, hours, month: date.slice(0, 7) })));
      await clearPendingDeletes(dates);
      addToast(t('Entries added'), 'success');
      scheduleBackgroundSync();
    } catch {
      addToast(t('Failed to save entries'), 'error');
    }
  }, [h, storeSaveMany, clearPendingDeletes, addToast, t, scheduleBackgroundSync]);

  const deleteEntry = useCallback(async (date: string) => {
    h([30, 50]);
    try {
      const existing = useAppStore.getState().allEntries.find(e => e.date === date);
      await storeDeleteEntry(date);
      await queueCloudDeletes([date]);
      scheduleBackgroundSync();
      const msg = existing ? `${t('Entry deleted')} (${existing.hours}h)` : t('Entry deleted');
      addToast(msg, 'warning', {
        label: t('Undo'),
        onClick: async () => {
          const store = useAppStore.getState();
          await store.undoDelete();
          await clearPendingDeletes([date]);
          scheduleBackgroundSync();
        }
      });
    } catch {
      addToast(t('Failed to delete entry'), 'error');
    }
  }, [h, storeDeleteEntry, queueCloudDeletes, clearPendingDeletes, addToast, t, scheduleBackgroundSync]);

  const {
    selectedTemplate,
    setSelectedTemplate,
    customFill,
    setCustomFill,
    showCustomFill,
    setShowCustomFill,
    isQuickFillOpen,
    setIsQuickFillOpen,
    handleApplyTemplate,
    smartFillUpToDay,
    smartFillPreview,
    getDefaultHours,
    clearMonth
  } = useQuickFill({
    viewDate,
    entries,
    excludeSundays,
    loadEntries,
    addToast,
    undoLabel: t('Undo'),
    onSync: scheduleBackgroundSync,
    onQueueDeletes: queueCloudDeletes,
    onClearDeletes: clearPendingDeletes
  });

  const {
    isPairModalOpen,
    setIsPairModalOpen,
    incomingPayload,
    setIncomingPayload,
    applyPairing,
    preparePairingSession,
    subscribeHostPairing,
    resolvePairingCode,
    exportPairingBackup,
    broadcastPairSuccess
  } = useDevicePairing({
    getDeviceId,
    loadEntries,
    addToast,
    haptic: h,
    strictOfflineMode: settings.strictOfflineMode,
    t
  });

  const applyTap = useDoubleTap(handleApplyTemplate);
  const clearTap = useDoubleTap(clearMonth);
  const syncTapActual = useDoubleTap(syncWithSupabaseAction);
  
  const clearAllData = async () => {
    const prevDates = useAppStore.getState().allEntries.map(e => e.date);
    await storeClearAll();
    await clearCloudData(prevDates);
    scheduleBackgroundSync();
    addToast(t('All data deleted'), 'warning', {
      label: t('Undo'),
      onClick: async () => {
        const store = useAppStore.getState();
        await store.undoDelete();
        await clearPendingDeletes(prevDates);
        scheduleBackgroundSync();
      }
    });
  };

  const deleteAllTap = useDoubleTap(clearAllData);
  const deleteEntryTap = useDoubleTap(async () => {
    const currentEditorDate = useAppStore.getState().editorDate;
    if (currentEditorDate) {
      await deleteEntry(currentEditorDate);
      setEditorDate(null);
    }
  });

  const handleOpenQuickFill = useCallback(() => {
    h(10);
    setIsQuickFillOpen(true);
  }, [h, setIsQuickFillOpen]);

  const isPairActive = isPairModalOpen || incomingPayload !== null;
  const handleOpenDevicePair = useCallback(() => setIsPairModalOpen(true), [setIsPairModalOpen]);

  useEffect(() => {
    if ((isQuickFillOpen && !openedModals.qf) || (isEditorOpen && !openedModals.ed) || (isPairActive && !openedModals.pair)) {
      setOpenedModals(m => ({ qf: m.qf || isQuickFillOpen, ed: m.ed || isEditorOpen, pair: m.pair || isPairActive }));
    }
  }, [isQuickFillOpen, isEditorOpen, isPairActive, openedModals]);

  const toggleTheme = async () => {
    const themes: ('light' | 'dark' | 'indigo')[] = ['light', 'dark', 'indigo'];
    const nextTheme = themes[(themes.indexOf(settings.theme) + 1) % themes.length];
    setSettings({ ...settings, theme: nextTheme });
  };

  const reducedMotionMode: 'always' | 'user' = isPowerSaveMode ? 'always' : 'user';

  // --- Renderers ---
  return (
    <>
      {screen === 'finance' && settings.enableFinanceLab ? (
        <OfflineFallbackBoundary
          title={settings.language === 'RUS' ? 'Finance Lab офлайн' : 'Finance Lab Offline'}
          retryText={settings.language === 'RUS' ? 'Повторить' : 'Try Again'}
          onBack={() => setScreen('settings')}
          backText={settings.language === 'RUS' ? 'Назад' : 'Back'}
        >
          <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-[var(--bg)]"><div className="w-8 h-8 border-2 border-[var(--t3)] border-t-[var(--a)] rounded-full animate-spin" /></div>}>
            <SecondaryMotionConfig reducedMotion={reducedMotionMode}>
              <FinancialDashboardView onBackToTracker={() => setScreen('settings')} />
            </SecondaryMotionConfig>
          </Suspense>
        </OfflineFallbackBoundary>
      ) : (
        <div className="flex items-start sm:items-center justify-center min-h-screen bg-[#111] font-['Epilogue_Variable']">

        <div id="frame" className="relative w-full sm:max-w-[393px] h-[100dvh] sm:h-[min(100vh,852px)] bg-[var(--bg)] overflow-hidden flex flex-col shadow-2xl sm:rounded-[52px] sm:border-[11px] sm:border-[#1c1c1e]">
        <Topbar haptic={h} syncStatus={syncStatus} lastSynced={lastSynced ?? settings.lastSync} strictMode={settings.strictOfflineMode} t={t} />

        {/* Main Content */}
        <div className="absolute inset-0 overflow-y-auto px-6 pt-[calc(64px+env(safe-area-inset-top))] pb-[calc(128px+env(safe-area-inset-bottom))] scrollbar-hide overscroll-y-none">
          <div key={screen} className="wt-screen-enter">
            {screen === 'home' ? (
              <HomeScreen
                viewDate={viewDate}
                setViewDate={setViewDate}
                getMonthName={getMonthName}
                totalEarned={totalEarned}
                goalPct={goalPct}
                totalHours={totalHours}
                entries={entries}
                settings={settings}
                setSettings={setSettings}
                setScreen={setScreen}
                calcEarnings={calcEarnings}
                t={t}
                curSym={curSym}
                deleteEntry={deleteEntry}
                haptic={h}
                chartData={chartData}
                smartFillPreview={smartFillPreview}
                onSmartFill={() => { void smartFillUpToDay(); }}
                onLogDay={setEditorDate}
              />
            ) : (
              <Suspense fallback={<div className="flex h-64 items-center justify-center"><div className="w-6 h-6 border-2 border-[var(--t3)] border-t-[var(--a)] rounded-full animate-spin" /></div>}>
                <SecondaryMotionConfig reducedMotion={reducedMotionMode}>
                {screen === 'calendar' && (
                  <CalendarScreen
                    viewDate={viewDate}
                    setViewDate={setViewDate}
                    entries={entries}
                    settings={settings}
                    setSettings={setSettings}
                    t={t}
                    defaultEditorHours={getDefaultHours()}
                    deleteEntry={deleteEntry}
                    saveEntry={saveEntry}
                    smartFillUpToDay={smartFillUpToDay}
                    smartFillPreview={smartFillPreview}
                    calcEarnings={calcEarnings}
                    curSym={curSym}
                    clearTap={deleteEntryTap}
                    clearMonthTap={clearTap}
                    haptic={h}
                    openQuickFill={handleOpenQuickFill}
                  />
                )}
                {screen === 'chart' && (
                  <OfflineFallbackBoundary
                    title={settings.language === 'RUS' ? 'Аналитика офлайн' : settings.language === 'GR' ? 'Στατιστικά εκτός σύνδεσης' : 'Analytics Offline'}
                    description={settings.language === 'RUS' ? 'Подключитесь к сети один раз, чтобы модуль графиков загрузился для работы офлайн.' : 'Connect to the internet once to download charts for offline use.'}
                    retryText={settings.language === 'RUS' ? 'Повторить' : 'Try Again'}
                  >
                    <AnalyticsScreen
                      t={t}
                      aiLangOverride={aiLangOverride}
                      setAiLangOverride={setAiLangOverride}
                      settings={settings}
                      haptic={h}
                      generateAiInsight={generateAiInsight}
                      isAiLoading={isAiLoading}
                      aiInsight={aiInsight}
                      setAiInsight={setAiInsight}
                      goalPct={goalPct}
                      entries={entries}
                      totalHours={totalHours}
                      curSym={curSym}
                      chartPeriod={chartPeriod}
                      setChartPeriod={setChartPeriod}
                      chartData={chartData}
                      availableMonths={availableMonths}
                    />
                  </OfflineFallbackBoundary>
                )}
                {screen === 'settings' && (
                  <SettingsScreen
                    settings={settings}
                    setSettings={setSettings}
                    t={t}
                    curSym={curSym}
                    haptic={h}
                    syncStatus={syncStatus}
                    syncErrorMsg={syncErrorMsg}
                    lastSynced={lastSynced}
                    syncTapActual={syncTapActual}
                    restoreFromCloud={restoreFromCloud}
                    deleteAllTap={deleteAllTap}
                    onWipeData={clearAllData}
                    toggleTheme={toggleTheme}
                    viewDate={viewDate}
                    calcEarnings={calcEarnings}
                    addToast={addToast}
                    onOpenDevicePair={handleOpenDevicePair}
                  />
                )}
                {screen === 'total' && <TotalScreen allEntries={allEntries} viewDate={viewDate} settings={settings} calcEarnings={calcEarnings} curSym={curSym} t={t} />}
                </SecondaryMotionConfig>
              </Suspense>
            )}
          </div>
        </div>

        <Navigation t={t} />

        {/* Quick Fill Sheet */}
        {(openedModals.qf || isQuickFillOpen) && (
        <Suspense fallback={null}>
        <SecondaryMotionConfig reducedMotion={reducedMotionMode}>
        <QuickFillModal
          isOpen={isQuickFillOpen}
          setIsOpen={setIsQuickFillOpen}
          t={t}
          haptic={h}
          selectedTemplate={selectedTemplate}
          setSelectedTemplate={setSelectedTemplate}
          showCustomFill={showCustomFill}
          setShowCustomFill={setShowCustomFill}
          customFill={customFill}
          setCustomFill={setCustomFill}
          excludeSundays={excludeSundays}
          setExcludeSundays={setExcludeSundays}
          applyTap={applyTap}
          clearTap={clearTap}
          smartFillPreview={smartFillPreview}
          onSmartFill={smartFillUpToDay}
        />
        </SecondaryMotionConfig>
        </Suspense>
        )}

        {/* Editor Sheet */}
        {(openedModals.ed || isEditorOpen) && (
        <Suspense fallback={null}>
        <SecondaryMotionConfig reducedMotion={reducedMotionMode}>
        <EditorModal
          settings={settings}
          curSym={curSym}
          calcEarnings={calcEarnings}
          saveEntry={saveEntry}
          deleteEntryTap={deleteEntryTap}
          t={t}
          haptic={h}
        />
        </SecondaryMotionConfig>
        </Suspense>
        )}

        {/* Device Pair & QR Sync Modal */}
        {(openedModals.pair || isPairActive) && (
        <Suspense fallback={null}>
        <DevicePairModal
          isOpen={isPairActive}
          onClose={() => {
            setIsPairModalOpen(false);
            setIncomingPayload(null);
          }}
          theme={settings.theme}
          incomingPayload={incomingPayload}
          deviceId={deviceId}
          localEntriesCount={allEntries.length}
          onApplyPairing={async (p, m) => { setIsPairModalOpen(true); await applyPairing(p, m); }}
          onPreparePairing={preparePairingSession}
          onSubscribeHost={subscribeHostPairing}
          onResolveCode={resolvePairingCode}
          onExportBackup={exportPairingBackup}
          onBroadcastSuccess={broadcastPairSuccess}
          addToast={addToast}
          t={t}
        />
        </Suspense>
        )}

        {/* Toasts */}
        <Toasts toasts={toasts} removeToast={removeToast} />
      </div>
    </div>
      )}
    </>
  );
}
