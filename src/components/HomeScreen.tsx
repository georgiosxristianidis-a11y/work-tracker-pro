import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { AppSettings } from '../constants';
import { Entry } from '../lib/db';
import { formatMoney, shiftMonth } from '../lib/utils';
import { AnimatedZero } from './AnimatedZero';
import { SuccessSparkles } from './SuccessSparkles';
import { useCelebration } from '../hooks/useCelebration';
import { RollingNumber } from './RollingNumber';
import { DynamicHeroCapsule } from './DynamicHeroCapsule';
import type { SmartFillPreview } from '../hooks/useQuickFill';

interface HomeScreenProps {
  viewDate: Date;
  setViewDate: (date: Date) => void;
  getMonthName: (date: Date) => string;
  totalEarned: number;
  goalPct: number;
  totalHours: number;
  entries: Entry[];
  settings: AppSettings;
  setSettings: React.Dispatch<React.SetStateAction<AppSettings>>;
  setScreen: (screen: 'home' | 'calendar' | 'chart' | 'total' | 'settings') => void;
  calcEarnings: (hours: number) => number;
  t: (key: string) => string;
  curSym: string;
  deleteEntry?: (date: string) => Promise<void>;
  haptic?: (pattern: number | number[]) => void;
  smartFillPreview: SmartFillPreview;
  onSmartFill: () => void;
  onLogDay: (date: string) => void;
}

export const HomeScreen = ({
  viewDate,
  setViewDate,
  getMonthName,
  totalEarned,
  goalPct,
  totalHours,
  entries,
  settings,
  setSettings,
  setScreen,
  calcEarnings,
  t,
  curSym,
  deleteEntry,
  haptic,
  smartFillPreview,
  onSmartFill,
  onLogDay
}: HomeScreenProps) => {

  const overtime = React.useMemo(() => entries.reduce((s, e) => s + Math.max(0, e.hours - settings.normal), 0), [entries, settings.normal]);

  const celebration = useCelebration({
    viewDate,
    totalEarned,
    goal: settings.goal,
    curSym,
    calcEarnings,
  });

  return (
    <div className="space-y-4 pt-1 relative">
      <SuccessSparkles
        active={celebration.active}
        glyph={celebration.glyph}
        count={celebration.count}
        duration={celebration.duration}
      />
      
      <div className="flex justify-between items-center">
        <div className="flex flex-col min-w-0">
          <span className="text-xs font-bold text-[var(--t3)] uppercase tracking-widest leading-none mb-1 ml-1">
            {viewDate.getFullYear()}
          </span>
          <h1 className="text-4xl font-black tracking-tighter text-[var(--t1)] truncate pr-2">
            {getMonthName(viewDate)}
          </h1>
        </div>
        <div className="flex items-center gap-2">

          <div className="flex gap-1.5">
            <button type="button" onClick={() => setViewDate(shiftMonth(viewDate, -1))} className="group p-1.5 rounded-xl apple-glass-btn text-[var(--t2)] hover:text-[var(--t1)] hover:shadow-sm active:scale-95 transition-[color,transform,box-shadow] duration-300" aria-label={t('Previous Month')}>
              <ChevronLeft size={18} strokeWidth={1.25} className="transition-transform duration-300 group-hover:-translate-x-0.5" />
            </button>
            <button type="button" onClick={() => setViewDate(shiftMonth(viewDate, 1))} className="group p-1.5 rounded-xl apple-glass-btn text-[var(--t2)] hover:text-[var(--t1)] hover:shadow-sm active:scale-95 transition-[color,transform,box-shadow] duration-300" aria-label={t('Next Month')}>
              <ChevronRight size={18} strokeWidth={1.25} className="transition-transform duration-300 group-hover:translate-x-0.5" />
            </button>
          </div>
        </div>
      </div>

      <div className="px-1">
        <DynamicHeroCapsule
          preview={smartFillPreview}
          onLogDay={onLogDay}
          onFillDays={onSmartFill}
          t={t}
          haptic={haptic}
        />
      </div>

      <div className="px-1">
        <div className="p-5 rounded-card apple-glass-panel flex flex-col gap-3 relative overflow-hidden">
          {/* Subtle accent gradient for premium feel without GPU blur-3xl filter cost */}
          <div
            className="absolute top-0 right-0 w-36 h-36 rounded-full pointer-events-none"
            style={{ background: 'radial-gradient(circle at top right, color-mix(in srgb, var(--a) 9%, transparent) 0%, transparent 70%)' }}
          />
          
          <span className="text-xs font-black uppercase tracking-widest text-[var(--t3)] relative z-10">{t('Monthly Summary')}</span>
          <div className="relative min-h-[104px] flex items-center">
            <div data-testid="monthly-stats" className={`w-full flex justify-center transition-opacity duration-500 ${totalHours === 0 ? 'opacity-0 invisible' : 'opacity-100 visible'}`}>
              <div
                onClick={() => { if (haptic) haptic(10); setSettings(s => ({ ...s, privacyMode: !s.privacyMode })); }}
                className="flex items-baseline gap-2 whitespace-nowrap cursor-pointer select-none"
                role="button"
                tabIndex={0}
                aria-label={settings.privacyMode ? t('Show Earnings') : t('Hide Earnings')}
              >
                {settings.privacyMode ? (
                  <span className="text-4xl font-black text-[var(--t2)] tracking-widest">{curSym} ••••</span>
                ) : (
                  <>
                    <span className="text-2xl text-[var(--t3)] font-light">{curSym}</span>
                    <RollingNumber
                      value={formatMoney(totalEarned)}
                      className="text-4xl font-black text-[var(--t1)] tabular-nums"
                    />
                  </>
                )}
              </div>
            </div>
            
            {totalHours === 0 && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <AnimatedZero type="hours" t={t} onClick={() => setScreen('calendar')} />
              </div>
            )}
          </div>

          {/* Integrated Goal Progress Bar */}
          <div className="pt-3 border-t border-[var(--b)]/60 space-y-2">
            <div className="flex justify-between items-center text-[10px] font-bold uppercase tracking-wider">
              <span className="text-[var(--t3)] tabular-nums transition-colors duration-500">
                {t('Goal:')} {settings.privacyMode ? `${curSym}••••` : `${curSym}${settings.goal}`}
              </span>
              <span className="text-[var(--a-text)] font-mono font-bold tabular-nums">{goalPct}%</span>
            </div>
            <div className="h-1.5 bg-[var(--b)] rounded-full overflow-hidden">
              <div
                className="h-full w-full bg-[var(--a)] rounded-full origin-left transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{ transform: `scaleX(${Math.min(100, Math.max(0, goalPct)) / 100})` }}
              />
            </div>
          </div>
        </div>
      </div>

      
    </div>
  );
};

