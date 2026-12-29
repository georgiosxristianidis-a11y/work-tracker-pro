import React from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Eye, EyeOff, Minus, Plus, Palette, Bell, Sliders, Check, RefreshCw, Database, FileText, Download, Upload, ChevronRight, Send, CalendarPlus, Smartphone, Zap, Terminal, CircleCheck, Save, AlignLeft, Table, QrCode, ExternalLink, LayoutDashboard, Type } from 'lucide-react';
import { AnimatedTrash } from './AnimatedTrash';
import { OpalHoldSheet } from './OpalHoldSheet';
import { FontsScreen } from './FontsScreen';
import { AppSettings } from '../constants';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useDataExport } from '../hooks/useDataExport';
import { useAppStore } from '../store/useAppStore';
import { AccountStatus, getAccountStatus, linkGoogleAccount, signInWithGoogleAccount } from '../lib/supabase';

const googleLogo = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="shrink-0">
    <path d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z" />
  </svg>
);

interface SettingsScreenProps {
  settings: AppSettings;
  setSettings: React.Dispatch<React.SetStateAction<AppSettings>>;
  t: (key: string) => string;
  curSym: string;
  haptic: (pattern?: number | number[], enabled?: boolean) => void;
  syncStatus: 'idle' | 'syncing' | 'success' | 'error';
  syncErrorMsg: string;
  lastSynced: string | null;
  syncTapActual: { trigger: () => void; isConfirming: boolean };
  restoreFromCloud: () => void;
  deleteAllTap: { trigger: () => void; isConfirming: boolean };
  onWipeData?: () => void | Promise<void>;
  toggleTheme: () => void;
  viewDate: Date;
  calcEarnings: (hours: number) => number;
  addToast: (msg: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
  onOpenDevicePair?: () => void;
}

export const SettingsScreen = ({
  settings, setSettings, t, curSym, haptic, syncStatus, syncErrorMsg,
  lastSynced, syncTapActual, restoreFromCloud, deleteAllTap, onWipeData, toggleTheme,
  viewDate, calcEarnings, addToast, onOpenDevicePair
}: SettingsScreenProps) => {
  const {
    exportCSV, exportTXT, exportPDF, exportICS,
    shareToTelegram, shareBackup, importBackup, isExporting
  } = useDataExport({
    settings,
    curSym,
    viewDate,
    calcEarnings,
    addToast,
    haptic
  });
  const backupInputRef = React.useRef<HTMLInputElement>(null);
  const { isInstallable, promptInstall } = usePWAInstall();

  const supabaseDashboardUrl = React.useMemo(() => {
    const rawUrl = import.meta.env.VITE_SUPABASE_URL || '';
    const match = rawUrl.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/);
    return match ? `https://supabase.com/dashboard/project/${match[1]}` : 'https://supabase.com/dashboard';
  }, []);

  const [localRate, setLocalRate] = React.useState(settings.rate === 0 ? '' : settings.rate.toString());
  const [localGoal, setLocalGoal] = React.useState(settings.goal === 0 ? '' : settings.goal.toString());

  React.useEffect(() => {
    setLocalRate(prev => {
      const current = parseFloat(prev || '0');
      return current !== settings.rate ? (settings.rate === 0 ? '' : settings.rate.toString()) : prev;
    });
  }, [settings.rate]);

  React.useEffect(() => {
    setLocalGoal(prev => {
      const current = parseFloat(prev || '0');
      return current !== settings.goal ? (settings.goal === 0 ? '' : settings.goal.toString()) : prev;
    });
  }, [settings.goal]);

  const [devTapCount, setDevTapCount] = React.useState(0);
  const [showTgConfirm, setShowTgConfirm] = React.useState(false);
  const [showSpyAnim, setShowSpyAnim] = React.useState(false);
  const offlineIconId = React.useId().replace(/:/g, '');
  const [showTgAnim, setShowTgAnim] = React.useState(false);

  const versionTapRef = React.useRef({ count: 0, lastTap: 0 });
  const [isUpdatingSW, setIsUpdatingSW] = React.useState(false);

  const [showWipeSheet, setShowWipeSheet] = React.useState(false);
  const [showFonts, setShowFonts] = React.useState(false);
  const [account, setAccount] = React.useState<AccountStatus | null>(null);
  const [confirmAccountSwitch, setConfirmAccountSwitch] = React.useState(false);
  React.useEffect(() => {
    let active = true;
    getAccountStatus().then((status) => { if (active) setAccount(status); }).catch(() => {});
    return () => { active = false; };
  }, []);
  const handleLinkGoogle = async () => {
    haptic(10);
    const error = await linkGoogleAccount(window.location.origin + window.location.pathname);
    if (error) addToast(error, 'error');
  };
  const handleSignInWithGoogle = async () => {
    haptic(10);
    if (!confirmAccountSwitch) {
      setConfirmAccountSwitch(true);
      return;
    }
    setConfirmAccountSwitch(false);
    const error = await signInWithGoogleAccount(window.location.origin + window.location.pathname);
    if (error) addToast(error, 'error');
  };

  const handleConfirmedWipe = React.useCallback(async () => {
    if (onWipeData) {
      await onWipeData();
    } else {
      deleteAllTap.trigger();
      deleteAllTap.trigger();
    }
  }, [deleteAllTap, onWipeData]);

  const handleVersionTap = async () => {
    if (isUpdatingSW) return;
    const now = Date.now();
    versionTapRef.current.count = now - versionTapRef.current.lastTap > 1500 ? 1 : versionTapRef.current.count + 1;
    versionTapRef.current.lastTap = now;
    if (versionTapRef.current.count < 5) return haptic?.(10);

    versionTapRef.current.count = 0;
    haptic?.([25, 50, 25]);
    setIsUpdatingSW(true);
    addToast(t('Checking for updates...'), 'info');

    const activate = (sw: ServiceWorker) => {
      addToast(t('Updating application...'), 'success');
      sw.postMessage({ type: 'SKIP_WAITING' });
      setTimeout(() => window.location.reload(), 600);
    };

    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (!reg) throw new Error('no_sw');
      if (reg.waiting) return activate(reg.waiting);
      await reg.update();
      const next = await navigator.serviceWorker.getRegistration();
      if (next?.waiting) return activate(next.waiting);
      if (next?.installing) {
        addToast(t('Updating application...'), 'info');
        next.installing.addEventListener('statechange', (e) => {
          if ((e.target as ServiceWorker).state === 'installed') activate(e.target as ServiceWorker);
        });
        return;
      }
      addToast(t('Latest version installed'), 'success');
    } catch {
      addToast(t('Latest version installed'), 'info');
    } finally {
      setIsUpdatingSW(false);
    }
  };

  if (showFonts) {
    return <FontsScreen t={t} curSym={curSym} haptic={haptic} onBack={() => setShowFonts(false)} />;
  }

  return (
    <div className="space-y-6">
      <div className="px-1 mt-6 flex items-center justify-between">
        <span 
          onClick={() => {
            if (devTapCount >= 6) {
              const nextState = !settings.developerMode;
              setSettings(s => ({ ...s, developerMode: nextState }));
              addToast(nextState ? "Developer Mode Unlocked" : "Developer Mode Locked", "success");
              setDevTapCount(0);
            } else {
              setDevTapCount(c => c + 1);
            }
          }}
          className="text-xs font-black text-[var(--t3)] select-none"
          data-testid="settings-title"
          aria-label="Settings"
        >
          {t('Settings')}
        </span>
      </div>
      
      <div className="space-y-4">
        {/* Privacy Block */}
        <div className="rounded-card apple-glass-panel overflow-hidden flex flex-col p-2">
          <div className="flex flex-col px-4 py-3.5">
            <div className="flex items-center gap-4 mb-3">
              <div className="w-10 h-10 rounded-[12px] bg-[var(--bg)] border border-[var(--b)] flex items-center justify-center text-[var(--t2)] shadow-[0_2px_8px_rgba(0,0,0,0.04)]">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              </div>
              <div className="flex-1 space-y-1">
                <span className="text-[11px] font-black text-[var(--t1)] block">{t('Privacy & Security')}</span>
                <span className="text-[9px] font-bold text-[var(--t3)] uppercase tracking-wider block">{t('Privacy & Offline')}</span>
              </div>
            </div>
            <div className="flex flex-col gap-2 p-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[var(--t2)] uppercase tracking-wider">{t('Privacy Mode (Blur)')}</span>
                <button 
                  onClick={() => setSettings(s => ({ ...s, privacyMode: !s.privacyMode }))}
                  className={`w-10 h-6 p-1 rounded-full border border-[var(--b)] transition-colors relative flex items-center shrink-0 ${settings.privacyMode ? 'bg-[var(--a)] border-[var(--a)]' : 'bg-[var(--bg)]'}`}
                  aria-label={settings.privacyMode ? t('Disable Privacy Mode') : t('Enable Privacy Mode')}
                >
                  <motion.div layout transition={{ type: 'spring', stiffness: 500, damping: 30 }} className={`w-4 h-4 rounded-full shadow-sm ${settings.privacyMode ? 'bg-[var(--bg)] ml-auto' : 'bg-[var(--t3)]'}`} />
                </button>
              </div>

              <div className="flex items-center justify-between mt-3 pt-3 border-t border-[var(--b)]/50">
                <div className="flex flex-col gap-1 pr-4">
                  <span className="text-xs font-black text-[var(--danger)] uppercase tracking-widest">{t('ANTI - AI')}</span>
                  <span className="text-[9px] font-bold text-[var(--t1)] uppercase tracking-wider">{t('Strict Offline Mode')}</span>
                  <span className="text-micro font-medium text-[var(--t3)] leading-snug">{t('Disable cloud sync & AI requests')}</span>
                </div>
                <button 
                  onClick={() => {
                    const nextVal = !settings.strictOfflineMode;
                    setSettings(s => ({ ...s, strictOfflineMode: nextVal }));
                    if (nextVal) {
                      setShowSpyAnim(true);
                      haptic(50);
                      setTimeout(() => setShowSpyAnim(false), 2000);
                    } else {
                      haptic(10);
                    }
                  }}
                  className={`w-10 h-6 p-1 rounded-full border border-[var(--b)] transition-colors relative flex items-center shrink-0 ${settings.strictOfflineMode ? 'bg-[var(--danger)] border-[var(--danger)]' : 'bg-[var(--bg)]'}`}
                >
                  <motion.div layout transition={{ type: 'spring', stiffness: 500, damping: 30 }} className={`w-4 h-4 rounded-full shadow-sm ${settings.strictOfflineMode ? 'bg-[var(--bg)] ml-auto' : 'bg-[var(--t3)]'}`} />
                </button>
              </div>


            </div>
          </div>
        </div>

        {/* Salary & Goal Block */}
        <div className="rounded-card apple-glass-panel overflow-hidden flex flex-col p-2">
          <div className="flex flex-col px-4 py-3.5 mb-2">
            <div className="flex items-center gap-4 mb-4">
              <div className="w-10 h-10 rounded-[12px] bg-[var(--bg)] border border-[var(--b)] flex items-center justify-center text-[var(--t2)] shadow-[0_2px_8px_rgba(0,0,0,0.04)]">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 6V4c0-.5.5-1 1-1h4c.5 0 1 .5 1 1v2" />
                  <rect width="18" height="12" x="3" y="6" rx="2" />
                </svg>
              </div>
              <div className="flex-1 space-y-1">
                <span className="text-[11px] font-black text-[var(--t1)] block">{t('Salary & Goal')}</span>
                <span className="text-[9px] font-bold text-[var(--t3)] uppercase tracking-wider block">{t('Manage your target revenue')}</span>
              </div>
              <button
                onClick={() => { haptic(10); setSettings(s => ({ ...s, privacyMode: !s.privacyMode })); }}
                className="flex items-center justify-center w-11 h-11 shrink-0 rounded-full apple-glass-btn text-[var(--t2)] hover:text-[var(--t1)] transition-all duration-300 active:scale-95 outline-none shadow-sm"
                aria-label={settings.privacyMode ? t('Show Earnings') : t('Hide Earnings')}
              >
                {settings.privacyMode ? <EyeOff size={20} strokeWidth={2} /> : <Eye size={20} strokeWidth={2} />}
              </button>
            </div>

            <div className="space-y-4">
              <div className="space-y-2">
                <span className="text-[9px] font-bold text-[var(--t2)] uppercase tracking-wider px-1">{t('Hourly Rate')}</span>
                <div className="flex p-1 rounded-panel bg-[var(--bg)] border border-[var(--b)] items-center focus-within:border-[var(--a)] transition-colors h-12">
                  <motion.button onClick={() => { haptic(10); setSettings(s => ({ ...s, rate: Math.max(0, s.rate - 1) })); }} className="w-12 h-full rounded-control apple-glass-btn flex items-center justify-center text-[var(--t2)] hover:text-[var(--t1)] transition-colors active:scale-95">
                    <Minus size={16} strokeWidth={2.5} />
                  </motion.button>
                  <div className={`flex items-center flex-1 justify-center text-[var(--t1)] px-2 transition-all duration-300 ${settings.privacyMode ? 'blur-md' : ''}`}>
                    <span className="text-sm font-black text-[var(--t3)] mr-1">{curSym}</span>
                    <input 
                      type="number" 
                      value={localRate} 
                      onChange={e => {
                        setLocalRate(e.target.value);
                        const num = parseFloat(e.target.value);
                        if (!isNaN(num)) setSettings(s => ({ ...s, rate: num }));
                        else if (e.target.value === '') setSettings(s => ({ ...s, rate: 0 }));
                      }} 
                      className="w-full bg-transparent text-center text-lg font-black outline-none placeholder:text-[var(--t3)] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" 
                      placeholder="0"
                    />
                  </div>
                  <motion.button onClick={() => { haptic(10); setSettings(s => ({ ...s, rate: s.rate + 1 })); }} className="w-12 h-full rounded-control apple-glass-btn flex items-center justify-center text-[var(--t2)] hover:text-[var(--t1)] transition-colors active:scale-95">
                    <Plus size={16} strokeWidth={2.5} />
                  </motion.button>
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-[9px] font-bold text-[var(--t2)] uppercase tracking-wider px-1">{t('Goal')} <span className="text-[var(--t3)]">/ mo</span></span>
                <div className="flex p-1 rounded-panel bg-[var(--bg)] border border-[var(--b)] items-center focus-within:border-[var(--a)] transition-colors h-12">
                  <motion.button onClick={() => { haptic(10); setSettings(s => ({ ...s, goal: Math.max(0, s.goal - 50) })); }} className="w-12 h-full rounded-control apple-glass-btn flex items-center justify-center text-[var(--t2)] hover:text-[var(--t1)] transition-colors active:scale-95">
                    <Minus size={16} strokeWidth={2.5} />
                  </motion.button>
                  <div className={`flex items-center flex-1 justify-center text-[var(--t1)] px-2 transition-all duration-300 ${settings.privacyMode ? 'blur-md' : ''}`}>
                    <span className="text-sm font-black text-[var(--t3)] mr-1">{curSym}</span>
                    <input 
                      type="number" 
                      value={localGoal} 
                      onChange={e => {
                        setLocalGoal(e.target.value);
                        const num = parseFloat(e.target.value);
                        if (!isNaN(num)) setSettings(s => ({ ...s, goal: num }));
                        else if (e.target.value === '') setSettings(s => ({ ...s, goal: 0 }));
                      }} 
                      className="w-full bg-transparent text-center text-lg font-black outline-none placeholder:text-[var(--t3)] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none" 
                      placeholder="0"
                    />
                  </div>
                  <motion.button onClick={() => { haptic(10); setSettings(s => ({ ...s, goal: s.goal + 50 })); }} className="w-12 h-full rounded-control apple-glass-btn flex items-center justify-center text-[var(--t2)] hover:text-[var(--t1)] transition-colors active:scale-95">
                    <Plus size={16} strokeWidth={2.5} />
                  </motion.button>
                </div>
              </div>

              <motion.button onClick={() => { setSettings({ ...settings }); addToast(t('Save'), 'success'); haptic(10); }} className="w-full h-14 rounded-panel bg-[var(--t1)] text-[var(--bg)] font-black text-xs mt-6 mb-2 transition-all shadow-md active:scale-95 flex items-center justify-center leading-none">
                {t('Save')}
              </motion.button>
            </div>
          </div>
        </div>

        {/* Appearance Block */}
        <div className="rounded-card apple-glass-panel overflow-hidden flex flex-col p-2">
          <div className="flex flex-col px-4 py-3.5 mb-2">
            <div className="flex items-center gap-4 mb-4">
              <div className="w-10 h-10 rounded-[12px] bg-[var(--bg)] border border-[var(--b)] flex items-center justify-center text-[var(--t2)] shadow-[0_2px_8px_rgba(0,0,0,0.04)]">
                <Palette size={18} strokeWidth={1.5} />
              </div>
              <div className="flex-1 space-y-1">
                <span className="text-[11px] font-black text-[var(--t1)] block">{t('Appearance & Config')}</span>
                <span className="text-[9px] font-bold text-[var(--t3)] uppercase tracking-wider block">{t('Customize the interface')}</span>
              </div>
            </div>
            
            <div className="space-y-4">
              <div className="space-y-2">
                <span className="text-[9px] font-bold text-[var(--t2)] uppercase tracking-wider px-1">{t('Theme')}</span>
                <div className="flex p-1 rounded-panel apple-glass-btn">
                  {(['light', 'dark', 'indigo'] as const).map(th => (
                    <button 
                      key={th}
                      onClick={() => {
                        const newSettings = { ...settings, theme: th };
                        setSettings(newSettings);
                        haptic(10);
                      }}
                      className={`flex-1 py-2.5 text-xs font-black rounded-control transition-all border ${settings.theme === th ? 'apple-glass-tab bg-[var(--bg-1)]/85 text-[var(--t1)] shadow-[0_2px_8px_rgba(0,0,0,0.06)] border-[var(--b)]' : 'text-[var(--t3)] hover:text-[var(--t2)] border-transparent'}`}
                    >
                      {t(th)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-[9px] font-bold text-[var(--t2)] uppercase tracking-wider px-1">{t('Language')}</span>
                <div className="flex p-1 rounded-panel apple-glass-btn">
                  {(['ENG', 'RUS', 'GR'] as const).map(lang => (
                    <button 
                      key={lang}
                      onClick={() => { setSettings(s => ({ ...s, language: lang })); haptic(10); }}
                      className={`flex-1 py-2.5 text-xs font-black rounded-control transition-all border ${settings.language === lang ? 'apple-glass-tab bg-[var(--bg-1)]/85 text-[var(--t1)] shadow-[0_2px_8px_rgba(0,0,0,0.06)] border-[var(--b)]' : 'text-[var(--t3)] hover:text-[var(--t2)] border-transparent'}`}
                    >
                      {lang}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-[9px] font-bold text-[var(--t2)] uppercase tracking-wider px-1">{t('Currency')}</span>
                <div className="flex p-1 rounded-panel apple-glass-btn">
                  {(['EUR', 'RUB'] as const).map(cur => (
                    <button 
                      key={cur}
                      onClick={() => { setSettings(s => ({ ...s, currency: cur })); haptic(10); }}
                      className={`flex-1 py-2.5 text-xs font-black rounded-control transition-all border ${settings.currency === cur ? 'apple-glass-tab bg-[var(--bg-1)]/85 text-[var(--t1)] shadow-[0_2px_8px_rgba(0,0,0,0.06)] border-[var(--b)]' : 'text-[var(--t3)] hover:text-[var(--t2)] border-transparent'}`}
                    >
                      {cur}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => { setShowFonts(true); haptic(10); }}
                className="w-full flex items-center justify-between h-14 px-4 rounded-panel apple-glass-btn hover:bg-[var(--b)] transition-all"
              >
                <div className="flex items-center gap-3.5"><Type size={16} className="text-[var(--t2)]"/> <span className="text-sm font-black text-[var(--t1)]">{t('Fonts')}</span></div>
                <ChevronRight size={16} className="text-[var(--t3)]"/>
              </button>


              
              {isInstallable && (
                <button 
                  onClick={promptInstall}
                  className="w-full flex items-center justify-between p-3.5 mt-2 rounded-panel apple-glass-btn hover:bg-[var(--b)] transition-colors"
                >
                  <span className="text-xs font-bold text-[var(--a)] uppercase tracking-wider">{t('Install App')}</span>
                  <Smartphone size={16} className="text-[var(--a)]" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Data & Backup Block */}
        <div className="rounded-card apple-glass-panel overflow-hidden flex flex-col p-2">
          <div className="flex flex-col px-4 py-3.5">
            <div className="flex items-center gap-4 mb-4">
              <div className="w-10 h-10 rounded-[12px] bg-[var(--bg)] border border-[var(--b)] flex items-center justify-center text-[var(--t2)] shadow-[0_2px_8px_rgba(0,0,0,0.04)]">
                <Database size={18} strokeWidth={1.5} />
              </div>
              <div className="flex-1 space-y-1">
                <span className="text-[11px] font-black text-[var(--t1)] block">{t('Data & Backup')}</span>
                <span className="text-[9px] font-bold text-[var(--t3)] uppercase tracking-wider block">{t('Export your records safely')}</span>
              </div>
            </div>
            
            <div className="space-y-3 mt-4">
              <button onClick={exportCSV} className="w-full flex items-center justify-between h-14 px-4 rounded-panel apple-glass-btn hover:bg-[var(--b)] transition-all">
                <div className="flex items-center gap-3.5"><FileText size={16} className="text-[var(--t2)]"/> <span className="text-sm font-black text-[var(--t1)]">{t('Export CSV')}</span></div>
                <ChevronRight size={16} className="text-[var(--t3)]"/>
              </button>
              <button onClick={exportTXT} className="w-full flex items-center justify-between h-14 px-4 rounded-panel apple-glass-btn hover:bg-[var(--b)] transition-all">
                <div className="flex items-center gap-3.5"><FileText size={16} className="text-[var(--t2)]"/> <span className="text-sm font-black text-[var(--t1)]">{t('Save .txt')}</span></div>
                <ChevronRight size={16} className="text-[var(--t3)]"/>
              </button>
              <button 
                onClick={() => exportPDF('year')} 
                disabled={isExporting}
                className="w-full flex items-center justify-between h-14 px-4 rounded-panel apple-glass-btn hover:bg-[var(--b)] transition-all disabled:opacity-50"
              >
                <div className="flex items-center gap-3.5"><Save size={16} className="text-[var(--t2)]"/> <span className="text-sm font-black text-[var(--t1)]">{t('PDF Report')}</span></div>
                <ChevronRight size={16} className="text-[var(--t3)]"/>
              </button>
              <button onClick={exportICS} className="w-full flex items-center justify-between h-14 px-4 rounded-panel apple-glass-btn hover:bg-[var(--b)] transition-all">
                <div className="flex items-center gap-3.5"><CalendarPlus size={16} className="text-[var(--t2)]"/> <span className="text-sm font-black text-[var(--t1)]">{t('Add to Calendar')}</span></div>
                <ChevronRight size={16} className="text-[var(--t3)]"/>
              </button>
              <button 
                onClick={() => { setShowTgConfirm(true); haptic(10); }} 
                disabled={settings.strictOfflineMode}
                className={`w-full flex items-center justify-between h-14 px-4 rounded-panel apple-glass-btn transition-all relative overflow-hidden group ${settings.strictOfflineMode ? 'opacity-50 grayscale cursor-not-allowed' : 'hover:bg-[var(--b)] text-[var(--t1)]'}`}
              >
                <div className={`flex items-center gap-3.5 relative ${settings.strictOfflineMode ? 'text-[var(--t3)]' : 'text-[var(--t1)]'}`}><Send size={16} /> <span className="text-sm font-black">{t('Share & Export...')}</span></div>
                <ChevronRight size={16} className={`relative ${settings.strictOfflineMode ? 'text-[var(--t3)]' : 'text-[var(--t1)]'}`}/>
              </button>
              <button onClick={shareBackup} className="w-full flex items-center justify-between h-14 px-4 rounded-panel apple-glass-btn hover:bg-[var(--b)] transition-all">
                <div className="flex items-center gap-3.5"><Download size={16} className="text-[var(--t2)]"/> <span className="text-sm font-black text-[var(--t1)]">{t('Backup Data')}</span></div>
                <ChevronRight size={16} className="text-[var(--t3)]"/>
              </button>
              <input
                ref={backupInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (file) importBackup(file);
                  e.target.value = '';
                }}
              />
              <button onClick={() => backupInputRef.current?.click()} className="w-full flex items-center justify-between h-14 px-4 rounded-panel apple-glass-btn hover:bg-[var(--b)] transition-all">
                <div className="flex items-center gap-3.5"><Upload size={16} className="text-[var(--t2)]"/> <span className="text-sm font-black text-[var(--t1)]">{t('Import Backup (JSON)')}</span></div>
                <ChevronRight size={16} className="text-[var(--t3)]"/>
              </button>
              {settings.enableFinanceLab && (
                <button 
                  onClick={() => {
                    useAppStore.getState().setScreen('finance');
                    haptic(10);
                  }}
                  className="w-full flex items-center justify-between h-14 px-4 rounded-panel apple-glass-btn hover:bg-[var(--b)] transition-all group"
                >
                  <div className="flex items-center gap-3.5">
                    <LayoutDashboard size={16} className="text-[var(--a)]" />
                    <span className="text-sm font-black text-[var(--t1)]">Financial Dashboard (Offline)</span>
                  </div>
                  <ChevronRight size={16} className="text-[var(--t3)] group-hover:translate-x-0.5 transition-transform" />
                </button>
              )}
            </div>
          </div>
        </div>


        {/* Device & System Block */}
        <div className="rounded-card apple-glass-panel overflow-hidden flex flex-col p-2">
          <div className="flex flex-col px-4 py-3.5 mb-2">
            <div className="flex items-center gap-4 mb-4">
              <div className="w-10 h-10 rounded-[12px] bg-[var(--bg)] border border-[var(--b)] flex items-center justify-center text-[var(--t2)] shadow-[0_2px_8px_rgba(0,0,0,0.04)]">
                <Sliders size={18} strokeWidth={1.5} />
              </div>
              <div className="flex-1 space-y-1">
                <span className="text-[11px] font-black text-[var(--t1)] block">{t('Device & System')}</span>
                <span className="text-[9px] font-bold text-[var(--t3)] uppercase tracking-wider block">{t('System preferences')}</span>
              </div>
            </div>

            <div className="flex flex-col gap-2 p-1">
              
              {/* Notifications */}
              <div className="flex items-center justify-between p-3.5 rounded-panel bg-[var(--bg)] border border-[var(--b)]">
                <div className="flex items-center gap-3">
                  <Bell size={16} className="text-[var(--t2)]" />
                  <span className="text-xs font-bold text-[var(--t2)] uppercase tracking-wider">{t('Notifications')}</span>
                </div>
                <button 
                  onClick={() => {
                    const newVal = !settings.notificationsEnabled;
                    setSettings(s => ({ ...s, notificationsEnabled: newVal }));
                    if (newVal) haptic(30, true);
                  }} 
                  className={`w-10 h-6 p-1 rounded-full border border-[var(--b)] transition-colors relative flex items-center ${settings.notificationsEnabled ? 'bg-[var(--a)] border-[var(--a)]' : 'bg-[var(--bg-1)] text-[var(--t3)]'}`}
                  aria-label={settings.notificationsEnabled ? t('Disable Notifications') : t('Enable Notifications')}
                >
                  <motion.div layout transition={{ type: 'spring', stiffness: 500, damping: 30 }} className={`w-4 h-4 rounded-full shadow-sm ${settings.notificationsEnabled ? 'bg-[var(--bg)] ml-auto' : 'bg-[var(--t3)]/50'}`} />
                </button>
              </div>

              {/* Haptics */}
              <div className="flex items-center justify-between p-3.5 mt-2 rounded-panel bg-[var(--bg)] border border-[var(--b)]">
                <div className="flex items-center gap-3">
                  <Smartphone size={16} className="text-[var(--t2)]" />
                  <span className="text-xs font-bold text-[var(--t2)] uppercase tracking-wider">{t('Haptics')}</span>
                </div>
                <button 
                  onClick={() => {
                    const newVal = !settings.hapticEnabled;
                    setSettings(s => ({ ...s, hapticEnabled: newVal }));
                    if (newVal) haptic(30, true);
                  }} 
                  className={`w-10 h-6 p-1 rounded-full border border-[var(--b)] transition-colors relative flex items-center ${settings.hapticEnabled ? 'bg-[var(--a)] border-[var(--a)]' : 'bg-[var(--bg-1)] text-[var(--t3)]'}`}
                  aria-label={settings.hapticEnabled ? t('Disable Haptics') : t('Enable Haptics')}
                >
                  <motion.div layout transition={{ type: 'spring', stiffness: 500, damping: 30 }} className={`w-4 h-4 rounded-full shadow-sm ${settings.hapticEnabled ? 'bg-[var(--bg)] ml-auto' : 'bg-[var(--t3)]/50'}`} />
                </button>
              </div>

              {/* Power Save Mode */}
              <div className="flex items-center justify-between p-3.5 mt-2 rounded-panel bg-[var(--bg)] border border-[var(--b)]">
                <div className="flex items-center gap-3">
                  <Zap size={16} className="text-[var(--t2)]" />
                  <div className="flex flex-col gap-0.5">
                    <span className="text-xs font-bold text-[var(--t2)] uppercase tracking-wider">{t('Power Save Mode')}</span>
                    <span className="text-[9px] font-medium text-[var(--t3)]">{t('Battery optimization')}</span>
                  </div>
                </div>
                <button 
                  onClick={() => {
                    const nextVal = !settings.powerSaveMode;
                    setSettings(s => ({ ...s, powerSaveMode: nextVal }));
                    haptic(10);
                  }}
                  className={`w-10 h-6 p-1 rounded-full border border-[var(--b)] transition-colors relative flex items-center shrink-0 ${settings.powerSaveMode ? 'bg-[var(--a)] border-[var(--a)]' : 'bg-[var(--bg-1)] text-[var(--t3)]'}`}
                  aria-label={settings.powerSaveMode ? t('Disable Power Save Mode') : t('Enable Power Save Mode')}
                >
                  <motion.div layout transition={{ type: 'spring', stiffness: 500, damping: 30 }} className={`w-4 h-4 rounded-full shadow-sm ${settings.powerSaveMode ? 'bg-[var(--bg)] ml-auto' : 'bg-[var(--t3)]/50'}`} />
                </button>
              </div>

              {/* Experimental Finance Lab Toggle (Zero-Byte until enabled) */}
              <div className="flex items-center justify-between p-3.5 mt-2 rounded-panel bg-[var(--bg)] border border-[var(--b)]">
                <div className="flex items-center gap-3">
                  <LayoutDashboard size={16} className="text-[var(--t2)]" />
                  <div className="flex flex-col gap-0.5">
                    <span className="text-xs font-bold text-[var(--t2)] uppercase tracking-wider">Finance Lab (Mockup)</span>
                    <span className="text-[9px] font-medium text-[var(--t3)]">Experimental preview</span>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setSettings(s => ({ ...s, enableFinanceLab: !s.enableFinanceLab }));
                    haptic(10);
                  }}
                  className={`w-10 h-6 p-1 rounded-full border border-[var(--b)] transition-colors relative flex items-center shrink-0 ${settings.enableFinanceLab ? 'bg-[var(--a)] border-[var(--a)]' : 'bg-[var(--bg-1)] text-[var(--t3)]'}`}
                  aria-label={settings.enableFinanceLab ? 'Disable Finance Lab' : 'Enable Finance Lab'}
                >
                  <motion.div layout transition={{ type: 'spring', stiffness: 500, damping: 30 }} className={`w-4 h-4 rounded-full shadow-sm ${settings.enableFinanceLab ? 'bg-[var(--bg)] ml-auto' : 'bg-[var(--t3)]/50'}`} />
                </button>
              </div>

            </div>
          </div>
        </div>
        {/* Cloud Sync Block */}
        <div className={`rounded-card apple-glass-panel overflow-hidden flex flex-col p-2 ${settings.strictOfflineMode ? 'opacity-50 grayscale' : ''}`}>
          <div className="flex flex-col px-4 py-3.5 mb-2 relative">
            {settings.strictOfflineMode && (
              <div className="absolute inset-0 z-20 flex items-center justify-center bg-[var(--bg-1)]/60 backdrop-blur-[2px]">
                <div className="text-xs font-black text-[var(--danger)] px-4 py-2 bg-[var(--danger)]/10 rounded-full border border-[var(--danger)]/30 backdrop-blur-md text-center leading-snug break-words max-w-[80%]">
                  {t('Blocked by Paranoia Mode')}
                </div>
              </div>
            )}
            <div className={`flex items-center gap-4 mb-4 ${settings.strictOfflineMode ? 'pointer-events-none' : ''}`}>
              <div className="w-10 h-10 rounded-[12px] bg-[var(--bg)] border border-[var(--b)] flex items-center justify-center text-[var(--t2)] shadow-[0_2px_8px_rgba(0,0,0,0.04)]">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />
                  <path d="M12 12v6" />
                  <path d="m9 15 3-3 3 3" />
                </svg>
              </div>
              <div className="flex-1 space-y-1">
                <span className="text-[11px] font-black text-[var(--t1)] block">{t('Cloud Sync')}</span>
                <span className="text-[9px] font-bold text-[var(--t3)] uppercase tracking-wider block">
                  {syncStatus === 'syncing' ? t('Syncing...') : (settings.lastSync || lastSynced) ? `${t('Last')}: ${settings.lastSync || lastSynced}` : t('Never synced')}
                </span>
              </div>
            </div>

            {syncStatus === 'error' && (
              <div className="mb-4 p-3 rounded-[12px] bg-[var(--danger-bg)] border border-[var(--danger)]/20 space-y-2">
                <div className="text-[10px] text-[var(--danger)] font-bold leading-relaxed break-words">
                  Error: {syncErrorMsg}
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--danger)]/15 text-[10px]">
                  <span className="font-medium text-[var(--t3)]">{t('Database paused?')}</span>
                  <a
                    href={supabaseDashboardUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-bold text-[var(--t2)] hover:text-[var(--t1)] underline underline-offset-2 flex items-center gap-1 transition-colors"
                  >
                    <span>{t('Wake in Supabase')}</span>
                    <ExternalLink size={10} />
                  </a>
                </div>
              </div>
            )}

            <button 
              onClick={syncTapActual.trigger}
              disabled={syncStatus === 'syncing' || settings.strictOfflineMode}
              className={`h-14 flex items-center justify-center gap-2 rounded-panel font-black text-xs active:scale-95 transition-all disabled:opacity-50 relative overflow-hidden shadow-[0_2px_10px_rgba(0,0,0,0.05)] ${
                syncStatus === 'success' ? 'bg-[var(--green)] text-white' : 
                'bg-[var(--t1)] text-[var(--bg)]'
              }`}
            >
              {syncStatus === 'syncing' ? (
                <><RefreshCw size={14} className="animate-spin" /> {t('Syncing...')}</>
              ) : syncTapActual.isConfirming ? (
                <div className="flex items-center gap-2">
                  <motion.div 
                    animate={{ scale: [1, 1.2, 1], opacity: [1, 0.5, 1] }}
                    transition={{ repeat: Infinity, duration: 1 }}
                    className="w-2 h-2 rounded-full bg-white shadow-[0_0_8px_white]"
                  />
                  {t('Tap to Sync')}
                </div>
              ) : syncStatus === 'success' ? (
                <><Check size={14} /> {t('Synchronized')}</>
              ) : syncStatus === 'error' ? (
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[var(--danger)] animate-pulse shrink-0" />
                  <span>{t('Sync Failed')}</span>
                </div>
              ) : (
                <><RefreshCw size={14} /> {t('Sync')}</>
              )}
            </button>

            <button
              onClick={() => { haptic(10); restoreFromCloud(); }}
              disabled={syncStatus === 'syncing' || settings.strictOfflineMode}
              className="h-12 mt-2 flex items-center justify-center gap-2 rounded-panel font-black text-xs active:scale-95 transition-all disabled:opacity-50 apple-glass-btn text-[var(--t1)] shadow-[0_2px_10px_rgba(0,0,0,0.05)]"
            >
              <Download size={14} /> {t('Restore from Cloud')}
            </button>

            <button
              onClick={() => { haptic(10); onOpenDevicePair?.(); }}
              disabled={settings.strictOfflineMode}
              className="h-12 mt-2 flex items-center justify-center gap-2 rounded-panel font-black text-xs active:scale-95 transition-all disabled:opacity-50 apple-glass-btn hover:bg-[var(--a-bg)] hover:border-[var(--a-b)] text-[var(--t1)] shadow-[0_2px_10px_rgba(0,0,0,0.05)]"
            >
              <QrCode size={14} className="text-[var(--a)]" /> {t('Pair Device (QR Code)')}
            </button>

            {account && (
              <div className="mt-2 p-3.5 rounded-panel bg-[var(--bg)] border border-[var(--b)] flex flex-col gap-2">
                <span className="text-[9px] font-bold text-[var(--t3)] uppercase tracking-wider">{t('Account')}</span>
                {account.isAnonymous ? (
                  <>
                    <span className="text-micro font-medium text-[var(--t3)] leading-snug">{t('Anonymous account: cloud data is lost if every device is reset. Link Google to recover it.')}</span>
                    <button
                      onClick={handleLinkGoogle}
                      disabled={settings.strictOfflineMode}
                      className="h-12 flex items-center justify-center gap-2 rounded-panel font-black text-xs active:scale-95 transition-all disabled:opacity-50 bg-[var(--t1)] text-[var(--bg)]"
                    >
                      {googleLogo}
                      {t('Link Google account')}
                    </button>
                    <button
                      onClick={handleSignInWithGoogle}
                      disabled={settings.strictOfflineMode}
                      className="h-12 flex items-center justify-center gap-2 rounded-panel font-black text-xs active:scale-95 transition-all disabled:opacity-50 border border-[var(--t1)] text-[var(--t1)]"
                    >
                      {googleLogo}
                      {confirmAccountSwitch ? t('Tap again: switch this device to the Google account') : t('Sign in with Google')}
                    </button>
                  </>
                ) : (
                  <span className="text-xs font-bold text-[var(--t1)] break-words">{t('Linked to Google')}: {account.email ?? 'Google'}</span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Danger Zone */}
        <div className="mt-12 pt-8 border-t border-[var(--danger)]/20 px-2 mb-12">
          <div className="flex flex-col gap-2 mb-4">
            <span className="text-xs font-black text-[var(--danger)]">Danger Zone</span>
            <span className="text-[9px] font-bold text-[var(--t3)] uppercase tracking-wider">Irreversible actions</span>
          </div>
          <button
            id="danger-wipe-btn"
            type="button"
            onClick={() => {
              haptic(8);
              setShowWipeSheet(true);
            }}
            className="wt-opal-btn w-full flex items-center justify-between h-14 px-4 rounded-panel transition-transform active:scale-[0.985] group"
          >
            <div className="flex items-center gap-3.5 relative z-10">
              <AnimatedTrash
                size={16}
                className="group-hover:scale-110 transition-transform"
              />
              <span className="text-sm font-black tracking-tight">
                {t('Wipe Data')}
              </span>
            </div>
            <span className="relative z-10 flex items-center">
              <ChevronRight size={16} className="opacity-70 transition-transform group-hover:translate-x-0.5" />
            </span>
          </button>
          <OpalHoldSheet
            isOpen={showWipeSheet}
            onClose={() => setShowWipeSheet(false)}
            onConfirm={handleConfirmedWipe}
            t={t}
            haptic={haptic}
          />
        </div>

        {/* Modals via Portal */}
        {createPortal(
          <>
        {/* Share Data Choice Modal */}
        {showTgConfirm && (
          <div className="absolute inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-md animate-in fade-in duration-200">
            <div className="bg-[var(--bg)] w-full max-w-sm rounded-card border border-[var(--b)] shadow-2xl p-6 space-y-6 animate-in zoom-in-95 duration-200">
              <div className="flex justify-center">
                <div className="w-12 h-12 rounded-full bg-[var(--tg-bg)] flex items-center justify-center text-[var(--tg)]">
                  <Send size={24} />
                </div>
              </div>
              <div className="text-center space-y-2">
                <h3 className="text-lg font-black text-[var(--t1)]">{t('Share Data')}</h3>
                <p className="text-sm font-medium text-[var(--t2)]">
                  {t('Choose the format you want to send:')}
                </p>
              </div>
              
              <div className="flex flex-col gap-2 pt-2">
                <button 
                  onClick={() => {
                    setShowTgConfirm(false);
                    setShowTgAnim(true);
                    haptic(50);
                    setTimeout(() => shareToTelegram('summary'), 1000);
                    setTimeout(() => setShowTgAnim(false), 2500);
                  }}
                  className="w-full flex items-center justify-between h-14 px-4 rounded-panel bg-[var(--bg-1)] border border-[var(--b)] hover:bg-[var(--b)] active:scale-[0.98] transition-all"
                >
                  <div className="flex items-center gap-3"><AlignLeft size={16} className="text-[var(--tg)]" /> <span className="text-sm font-black text-[var(--t1)]">{t('Short Summary (Text)')}</span></div>
                  <ChevronRight size={16} className="text-[var(--t3)]" />
                </button>

                <button 
                  onClick={() => {
                    setShowTgConfirm(false);
                    setShowTgAnim(true);
                    haptic(50);
                    setTimeout(() => shareToTelegram('txt'), 1000);
                    setTimeout(() => setShowTgAnim(false), 2500);
                  }}
                  className="w-full flex items-center justify-between h-14 px-4 rounded-panel bg-[var(--bg-1)] border border-[var(--b)] hover:bg-[var(--b)] active:scale-[0.98] transition-all"
                >
                  <div className="flex items-center gap-3"><FileText size={16} className="text-[var(--t2)]" /> <span className="text-sm font-black text-[var(--t1)]">{t('Detailed Report (TXT)')}</span></div>
                  <ChevronRight size={16} className="text-[var(--t3)]" />
                </button>

                <button 
                  onClick={() => {
                    setShowTgConfirm(false);
                    setShowTgAnim(true);
                    haptic(50);
                    setTimeout(() => shareToTelegram('pdf'), 1000);
                    setTimeout(() => setShowTgAnim(false), 2500);
                  }}
                  className="w-full flex items-center justify-between h-14 px-4 rounded-panel bg-[var(--bg-1)] border border-[var(--b)] hover:bg-[var(--b)] active:scale-[0.98] transition-all"
                >
                  <div className="flex items-center gap-3"><FileText size={16} className="text-[var(--a)]" /> <span className="text-sm font-black text-[var(--t1)]">{t('Visual Report (PDF)')}</span></div>
                  <ChevronRight size={16} className="text-[var(--t3)]" />
                </button>

                <button 
                  onClick={() => {
                    setShowTgConfirm(false);
                    setShowTgAnim(true);
                    haptic(50);
                    setTimeout(() => shareToTelegram('csv'), 1000);
                    setTimeout(() => setShowTgAnim(false), 2500);
                  }}
                  className="w-full flex items-center justify-between h-14 px-4 rounded-panel bg-[var(--bg-1)] border border-[var(--b)] hover:bg-[var(--b)] active:scale-[0.98] transition-all"
                >
                  <div className="flex items-center gap-3"><Table size={16} className="text-[var(--t2)]" /> <span className="text-sm font-black text-[var(--t1)]">{t('Spreadsheet (CSV)')}</span></div>
                  <ChevronRight size={16} className="text-[var(--t3)]" />
                </button>

                <button 
                  onClick={() => {
                    setShowTgConfirm(false);
                    setShowTgAnim(true);
                    haptic(50);
                    setTimeout(() => shareToTelegram('json'), 1000);
                    setTimeout(() => setShowTgAnim(false), 2500);
                  }}
                  className="w-full flex items-center justify-between h-14 px-4 rounded-panel bg-[var(--bg-1)] border border-[var(--b)] hover:bg-[var(--b)] active:scale-[0.98] transition-all"
                >
                  <div className="flex items-center gap-3"><Database size={16} className="text-[var(--t2)]" /> <span className="text-sm font-black text-[var(--t1)]">{t('Full Backup (JSON)')}</span></div>
                  <ChevronRight size={16} className="text-[var(--t3)]" />
                </button>
              </div>

              <div className="flex gap-3 pt-2">
                <button 
                  onClick={() => setShowTgConfirm(false)}
                  className="w-full py-3.5 rounded-panel bg-[var(--bg)] text-[var(--t2)] font-bold text-sm hover:text-[var(--t1)] hover:bg-[var(--b)] border border-[var(--b)] transition-colors active:scale-95"
                >
                  {t('Cancel')}
                </button>
              </div>
            </div>
          </div>
        )}



        {/* Spy Mode / Anti-AI Animation Overlay */}
        <AnimatePresence>
          {showSpyAnim && (
            <div className="absolute inset-0 z-[200] flex flex-col items-center justify-center bg-[var(--bg)]/95 backdrop-blur-xl font-mono">
              <motion.div
                  initial={{ scale: 0.8, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 1.2, opacity: 0 }}
                  transition={{ type: 'spring', damping: 15 }}
                  className="flex flex-col items-center gap-6"
                >
                  <div className="relative w-24 h-24 flex items-center justify-center">
                    <div
                      className="absolute -inset-4 rounded-full pointer-events-none animate-pulse"
                      style={{ background: 'radial-gradient(circle, var(--green-bg) 0%, transparent 72%)' }}
                    />
                    <svg
                      width="96"
                      height="96"
                      viewBox="0 0 100 100"
                      className="relative z-10 text-[var(--green)]"
                      aria-hidden="true"
                    >
                      <defs>
                        <linearGradient id={`${offlineIconId}-grad`} x1="20%" y1="0%" x2="80%" y2="100%">
                          <stop offset="0%" stopColor="currentColor" stopOpacity="0.84" />
                          <stop offset="100%" stopColor="currentColor" stopOpacity="1" />
                        </linearGradient>
                        <mask id={`${offlineIconId}-mask`}>
                          <rect width="100" height="100" fill="white" />
                          <path
                            d="M 41.5 46 V 37.5 A 8.5 8.5 0 0 1 58.5 37.5 V 46"
                            fill="none"
                            stroke="black"
                            strokeWidth="4.8"
                            strokeLinecap="round"
                          />
                          <rect x="34.5" y="45" width="31" height="23.5" rx="6" fill="black" />
                        </mask>
                      </defs>
                      <path
                        d="M 47.4 8.3 Q 50 7 52.6 8.3 C 66 14.8 76.5 17.6 84.8 18.8 C 87.9 19.3 89.8 21.8 89.8 25.2 V 47 C 89.8 68.5 73.2 84.2 52.5 92.2 Q 50 93.2 47.5 92.2 C 26.8 84.2 10.2 68.5 10.2 47 V 25.2 C 10.2 21.8 12.1 19.3 15.2 18.8 C 23.5 17.6 34 14.8 47.4 8.3 Z"
                        fill={`url(#${offlineIconId}-grad)`}
                        mask={`url(#${offlineIconId}-mask)`}
                      />
                    </svg>
                  </div>
                  <div className="text-center space-y-2">
                    <motion.h2 
                      initial={{ y: 10, opacity: 0 }}
                      animate={{ y: 0, opacity: 1 }}
                      transition={{ delay: 0.2 }}
                      className="text-2xl font-black text-[var(--green)]"
                    >
                      Offline Mode
                    </motion.h2>
                    <motion.p
                      initial={{ y: 10, opacity: 0 }}
                      animate={{ y: 0, opacity: 1 }}
                      transition={{ delay: 0.4 }}
                      className="text-[var(--green)]/70 text-sm font-medium tracking-widest"
                    >
                      CLOUD SYNC DISABLED. DATA STAYS ON DEVICE.
                    </motion.p>
                    <motion.div 
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: 0.6 }}
                      className="flex items-center justify-center gap-2 mt-4 text-xs text-[var(--green)]/50"
                    >
                      <Terminal size={12} />
                      <span>LOCAL-ONLY MODE ENGAGED</span>
                    </motion.div>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>

        {/* Telegram WOW Animation Overlay */}
        <AnimatePresence>
          {showTgAnim && (
            <div className="absolute inset-0 z-[200] flex flex-col items-center justify-center bg-[var(--bg)]/90 backdrop-blur-xl">
                <motion.div
                  initial={{ y: 100, opacity: 0, scale: 0.5 }}
                  animate={{ y: 0, opacity: 1, scale: 1 }}
                  exit={{ y: -100, opacity: 0, scale: 0.5 }}
                  transition={{ type: 'spring', stiffness: 200, damping: 15 }}
                  className="flex flex-col items-center gap-6"
                >
                  <motion.div 
                    animate={{ 
                      y: [-10, 10, -10],
                      rotate: [-5, 5, -5]
                    }}
                    transition={{ repeat: Infinity, duration: 2 }}
                    className="w-32 h-32 bg-[var(--bg-1)] border border-[var(--b)] rounded-full flex items-center justify-center shadow-2xl"
                  >
                    <Send size={64} className="text-[var(--tg)] ml-2" />
                  </motion.div>
                  <div className="text-center space-y-2">
                    <motion.h2 
                      initial={{ opacity: 0, scale: 0.8 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ delay: 0.3 }}
                      className="text-3xl font-black text-[var(--t1)]"
                    >
                      Sending
                    </motion.h2>
                    <motion.div 
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: 0.5 }}
                      className="flex items-center justify-center gap-2 text-[var(--t2)] font-bold tracking-widest"
                    >
                      <CircleCheck size={18} />
                      <span>DATA PACKAGED</span>
                  </motion.div>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

          </>,
          document.getElementById('frame') || document.body
        )}
        {/* Footer Area */}
        <div className="flex flex-col items-center justify-center pt-6 pb-8 gap-4">
          <button
            type="button"
            onClick={handleVersionTap}
            disabled={isUpdatingSW}
            className="text-[9px] font-black uppercase tracking-[0.2em] text-[var(--t3)] opacity-70 hover:opacity-100 active:scale-95 transition-all select-none cursor-pointer focus:outline-none"
            aria-label={t('Checking for updates...')}
          >
            v{__APP_VERSION__}
          </button>
        </div>
      </div>
    </div>
  );
}
