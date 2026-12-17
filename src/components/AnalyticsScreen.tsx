import React, { Suspense, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { RefreshCw, Sparkles, Plus, Calendar } from 'lucide-react';
import { AppSettings, MONTH_NAMES, MONTH_NAMES_RUS, MONTH_NAMES_GR } from '../constants';
import { Entry } from '../lib/db';
import { CountingNumber } from './CountingNumber';

import { lazyWithRetry } from './OfflineFallbackBoundary';
import type { ChartDataItem } from './AnalyticsChart';
import type { ChartPeriod } from '../hooks/useTrends';
const AnalyticsChart = lazyWithRetry(() => import('./AnalyticsChart'));

interface AnalyticsScreenProps {
  t: (key: string) => string;
  aiLangOverride: AppSettings['language'] | null;
  setAiLangOverride: React.Dispatch<React.SetStateAction<AppSettings['language'] | null>>;
  settings: AppSettings;
  haptic: (pattern?: number | number[]) => void;
  generateAiInsight: () => void;
  isAiLoading: boolean;
  aiInsight: string | null;
  setAiInsight: React.Dispatch<React.SetStateAction<string | null>>;
  goalPct: number;
  entries: Entry[];
  totalHours: number;
  curSym: string;
  chartPeriod: ChartPeriod;
  setChartPeriod: React.Dispatch<React.SetStateAction<ChartPeriod>>;
  chartData: ChartDataItem[];
  availableMonths: string[];
}

// AI insights are frozen by product decision; set to true to bring the buttons back.
const AI_INSIGHT_ENABLED: boolean = false;

export const AnalyticsScreen = ({
  t, aiLangOverride, setAiLangOverride, settings, haptic, generateAiInsight,
  isAiLoading, aiInsight, setAiInsight, goalPct, entries, totalHours,
  curSym, chartPeriod, setChartPeriod, chartData, availableMonths
}: AnalyticsScreenProps) => {
  const [widgetIdx, setWidgetIdx] = useState(0);
  const [chartType, setChartType] = useState<'area' | 'bar'>('area');

  const monthNames = settings.language === 'RUS' ? MONTH_NAMES_RUS
    : settings.language === 'GR' ? MONTH_NAMES_GR
    : MONTH_NAMES;
  const formatMonth = (key: string) => `${monthNames[Number(key.slice(5, 7)) - 1].slice(0, 3)} ${key.slice(0, 4)}`;
  const customPeriod = typeof chartPeriod === 'object' ? chartPeriod : null;
  const periodOptions: { value: 3 | 6 | 12 | 'all' | 'custom'; label: string }[] = [
    { value: 3, label: `3 ${t('mo')}` },
    { value: 6, label: `6 ${t('mo')}` },
    { value: 12, label: `12 ${t('mo')}` },
    { value: 'all', label: t('All') },
    { value: 'custom', label: t('Range') }
  ];
  const selectPeriod = (value: 3 | 6 | 12 | 'all' | 'custom') => {
    if (value !== 'custom') return setChartPeriod(value);
    if (customPeriod) return;
    setChartPeriod({
      from: availableMonths[Math.max(0, availableMonths.length - 6)],
      to: availableMonths[availableMonths.length - 1]
    });
  };
  const segmentClass = (active: boolean) => `flex-1 py-1.5 text-xs font-bold rounded-control transition-all ${
    active
      ? 'apple-glass-tab bg-[var(--bg-1)]/85 text-[var(--t1)] shadow-[0_2px_8px_rgba(0,0,0,0.06)] border border-[var(--b)]'
      : 'text-[var(--t3)] hover:text-[var(--t2)] border border-transparent'
  }`;
  const monthSelectClass = 'flex-1 min-w-0 px-3 py-2 text-xs font-bold rounded-control apple-glass-btn bg-transparent text-[var(--t1)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--a)]';

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-black tracking-tight text-[var(--t1)]">{t('Analytics')}</h1>
        {AI_INSIGHT_ENABLED && <div className="flex items-center gap-2">
          <motion.button
            whileTap={{ scale: 0.95, y: 2 }}
            transition={{ type: "spring", stiffness: 400, damping: 10 }}
            onClick={() => {
              haptic(10);
              const langs: ('ENG' | 'RUS' | 'GR')[] = ['ENG', 'RUS', 'GR'];
              const current = aiLangOverride || settings.language;
              const nextLang = langs[(langs.indexOf(current) + 1) % langs.length];
              setAiLangOverride(nextLang);
            }}
            className="h-9 px-3 flex items-center justify-center rounded-xl apple-glass-btn text-[var(--t2)] hover:text-[var(--t1)] transition-colors text-xs font-black tracking-widest"
          >
            {aiLangOverride || settings.language}
          </motion.button>
          <motion.button 
            whileTap={{ scale: 0.95, y: 2 }}
            transition={{ type: "spring", stiffness: 400, damping: 10 }}
            onClick={generateAiInsight} 
            disabled={isAiLoading}
            className="w-9 h-9 flex items-center justify-center rounded-xl bg-[var(--a)] text-[var(--bg)] disabled:opacity-50"
          >
            {isAiLoading ? <RefreshCw size={18} className="animate-spin" /> : <Sparkles size={18} />}
          </motion.button>
        </div>}
      </div>

      <AnimatePresence>
        {aiInsight && (
          <motion.div 
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            className="p-6 rounded-card apple-glass-panel text-[var(--t1)] relative overflow-hidden"
          >
            <div className="flex items-center justify-between mb-4">
              <span className="text-[11px] font-black uppercase tracking-[0.15em] text-[var(--t3)] flex items-center gap-1.5">
                <Sparkles size={14} className="text-[var(--a)]" />
                {t('AI Insight')}
              </span>
              <button 
                onClick={() => setAiInsight(null)} 
                className="p-1.5 rounded-full hover:bg-[var(--b)] transition-colors opacity-50 hover:opacity-100 -mr-1.5 -mt-1.5 active:scale-95"
                aria-label={t('Close')}
              >
                <Plus size={18} className="rotate-45" />
              </button>
            </div>
            <div className="text-sm font-medium leading-relaxed tracking-tight space-y-3 text-[var(--t2)]">
              {aiInsight.split('\n').filter(line => line.trim().length > 0).map((line, index) => (
                <p key={index}>{line}</p>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="relative w-full -mx-1 overflow-hidden">
        <motion.div 
          className="flex items-stretch w-full cursor-grab active:cursor-grabbing"
          drag="x"
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={0.05}
          onDragEnd={(e, { offset, velocity }) => {
            if (offset.x < -30 || velocity.x < -300) {
              haptic(10);
              setWidgetIdx(w => Math.min(2, w + 1));
            } else if (offset.x > 30 || velocity.x > 300) {
              haptic(10);
              setWidgetIdx(w => Math.max(0, w - 1));
            }
          }}
          animate={{ x: `-${widgetIdx * 100}%` }}
          transition={{ type: "spring", stiffness: 300, damping: 30 }}
        >
          {/* Slide 0: Goal Widget */}
          <div className="w-full flex-shrink-0 px-1">
            <div className="h-full p-8 rounded-card apple-glass-panel flex flex-col items-center justify-between gap-6 relative overflow-hidden">
              
              <div className="relative w-48 h-48 flex items-center justify-center shrink-0">
                <div aria-hidden="true" className="absolute inset-6 rounded-full bg-[var(--a)] opacity-[0.12] blur-3xl pointer-events-none" />
                <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 192 192">
                  <defs>
                    <filter id="goalRingGlow" x="-20%" y="-20%" width="140%" height="140%">
                      <feGaussianBlur stdDeviation="3.5" result="blur" />
                      <feComposite in="SourceGraphic" in2="blur" operator="over" />
                    </filter>
                  </defs>
                  <circle cx={96} cy={96} r={88} fill="none" stroke="var(--b)" strokeWidth={1.5} strokeDasharray="3 5" opacity={0.6} />
                  <circle cx={96} cy={96} r={78} fill="none" stroke="var(--b)" strokeWidth={8} />
                  <motion.circle 
                    cx={96} cy={96} r={78} fill="none" stroke="var(--a)" strokeWidth={8} 
                    strokeDasharray={490}
                    initial={false}
                    animate={{ strokeDashoffset: 490 - (490 * Math.min(100, Math.max(0, goalPct || 0))) / 100 }}
                    transition={{ type: "spring", stiffness: 300, damping: 20 }}
                    strokeLinecap="round"
                    style={{ filter: 'url(#goalRingGlow)' }}
                  />
                </svg>
                <div className="text-center space-y-1 relative z-10">
                  <div className="text-4xl font-black tabular-nums tracking-tight text-[var(--t1)]"><CountingNumber value={goalPct} decimals={1} />%</div>
                  <div className="text-micro font-bold text-[var(--t3)]">{t('of Goal')}</div>
                </div>
              </div>
              <div className="grid grid-cols-4 w-full gap-2 pt-6 border-t border-[var(--b)]">
                <div className="text-center space-y-1">
                  <div className="text-lg font-black tabular-nums text-[var(--t1)]">{entries.length}</div>
                  <div className="text-micro font-bold text-[var(--t3)]">{t('Days')}</div>
                </div>
                <div className="text-center space-y-1">
                  <div className="text-lg font-black tabular-nums text-[var(--t1)]">{totalHours}h</div>
                  <div className="text-micro font-bold text-[var(--t3)]">{t('Hours')}</div>
                </div>
                <div className="text-center space-y-1">
                  <div className={`text-lg font-black tabular-nums text-[var(--t1)] transition-all duration-500 ${settings.privacyMode ? 'blur-md opacity-25 select-none pointer-events-none' : ''}`}>
                    {curSym}{settings.goal}
                  </div>
                  <div className="text-micro font-bold text-[var(--t3)]">{t('Goal')}</div>
                </div>
                <div className="text-center space-y-1 flex flex-col items-center">
                  <div className="flex gap-[1px] h-[28px] items-center justify-center pt-1">
                    {(() => {
                      const cols = 8;
                      const today = new Date();
                      const grid = [];
                      const eMap = new Map((entries || []).map(e => [e.date, e.hours]));
                      for(let i = cols - 1; i >= 0; i--) {
                        const week = [];
                        for(let j = 0; j < 7; j++) {
                          const d = new Date(today);
                          d.setUTCDate(d.getUTCDate() - (i * 7 + (6 - j)));
                          const ds = d.toISOString().split('T')[0];
                          const hours = eMap.get(ds) || 0;
                          let intensityClass = 'bg-[var(--b)] opacity-30';
                          if(hours > 0 && hours <= 4) intensityClass = 'bg-[var(--a)] opacity-40';
                          else if(hours > 4 && hours <= 8) intensityClass = 'bg-[var(--a)] opacity-70';
                          else if(hours > 8) intensityClass = 'bg-[var(--a)] opacity-100 shadow-[0_0_4px_var(--a)] shadow-[var(--a)]/50';
                          
                          week.push(
                            <div 
                              key={ds}
                              className={`w-[3px] h-[3px] rounded-[1px] ${intensityClass}`}
                            />
                          );
                        }
                        grid.push(<div key={i} className="flex flex-col gap-[1px] justify-center">{week}</div>);
                      }
                      return grid;
                    })()}
                  </div>
                  <div className="text-micro font-bold text-[var(--t3)]">{t('Activity')}</div>
                </div>
              </div>
            </div>
          </div>

          {/* Slide 1: Earnings */}
          <div className="w-full flex-shrink-0 px-1">
            <div className="h-full p-8 rounded-card apple-glass-panel flex flex-col gap-6">
              <div className="flex flex-col mb-4 gap-3">
                <span className="text-micro font-bold uppercase tracking-[0.2em] text-[var(--t3)]">{t('Monthly Activity')}</span>
                
                <div className="flex flex-col gap-2 w-full">
                  <div className="flex gap-2">
                    <div className="flex-1 flex p-1 rounded-panel apple-glass-btn">
                      <button
                        onClick={() => { haptic(8); setChartType('area'); }}
                        className={`flex-1 py-1.5 text-xs font-bold rounded-control transition-all ${
                          chartType === 'area' 
                            ? 'apple-glass-tab bg-[var(--bg-1)]/85 text-[var(--t1)] shadow-[0_2px_8px_rgba(0,0,0,0.06)] border border-[var(--b)]' 
                            : 'text-[var(--t3)] hover:text-[var(--t2)] border border-transparent'
                        }`}
                      >
                        {t('Area')}
                      </button>
                      <button
                        onClick={() => { haptic(8); setChartType('bar'); }}
                        className={`flex-1 py-1.5 text-xs font-bold rounded-control transition-all ${
                          chartType === 'bar' 
                            ? 'apple-glass-tab bg-[var(--bg-1)]/85 text-[var(--t1)] shadow-[0_2px_8px_rgba(0,0,0,0.06)] border border-[var(--b)]' 
                            : 'text-[var(--t3)] hover:text-[var(--t2)] border border-transparent'
                        }`}
                      >
                        {t('Bar')}
                      </button>
                    </div>
                  </div>

                  <div className="flex p-1 rounded-panel apple-glass-btn w-full">
                    {periodOptions.map((opt) => (
                      <button
                        key={opt.value}
                        onClick={() => { haptic(10); selectPeriod(opt.value); }}
                        className={segmentClass(opt.value === 'custom' ? customPeriod !== null : chartPeriod === opt.value)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {customPeriod && (
                    <div className="flex items-center gap-2 w-full">
                      <select
                        aria-label={t('From')}
                        value={customPeriod.from}
                        onChange={(e) => {
                          const from = e.target.value;
                          setChartPeriod({ from, to: customPeriod.to < from ? from : customPeriod.to });
                        }}
                        className={monthSelectClass}
                      >
                        {availableMonths.map((m) => <option key={m} value={m}>{formatMonth(m)}</option>)}
                      </select>
                      <span aria-hidden="true" className="text-xs font-bold text-[var(--t3)]">-</span>
                      <select
                        aria-label={t('To')}
                        value={customPeriod.to}
                        onChange={(e) => setChartPeriod({ from: customPeriod.from, to: e.target.value })}
                        className={monthSelectClass}
                      >
                        {availableMonths.filter((m) => m >= customPeriod.from).map((m) => <option key={m} value={m}>{formatMonth(m)}</option>)}
                      </select>
                    </div>
                  )}
                </div>
              </div>
              <div className={`flex-1 w-full flex items-center min-h-[14rem] transition-all duration-500 ${settings.privacyMode ? 'blur-md select-none pointer-events-none' : ''}`}>
                <div className="w-full h-56">
                  <Suspense fallback={<div className="w-full h-full flex flex-col items-center justify-center animate-pulse"><div className="w-5 h-5 border-2 border-[var(--a)] border-t-transparent rounded-full animate-spin"></div></div>}>
                    <AnalyticsChart chartData={chartData} curSym={curSym} goal={settings.goal} t={t} chartType={chartType} privacyMode={settings.privacyMode} />
                  </Suspense>
                </div>
              </div>
            </div>
          </div>

          {/* Slide 2: Activity Map (Detailed) */}
          <div className="w-full flex-shrink-0 px-1">
            <div className="h-full p-6 rounded-card apple-glass-panel flex flex-col gap-4">
              <div className="flex items-center gap-2">
                <Calendar size={14} className="text-[var(--t3)]" />
                <span className="text-xs font-black text-[var(--t3)]">{t('Activity Map')}</span>
              </div>
              <div className="flex-1 relative w-full overflow-hidden flex flex-col justify-center">
                <div className="absolute left-0 top-0 bottom-0 w-6 bg-gradient-to-r from-[var(--bg-1)] to-transparent z-10 pointer-events-none" />
                <div className="absolute right-0 top-0 bottom-0 w-6 bg-gradient-to-l from-[var(--bg-1)] to-transparent z-10 pointer-events-none" />
                <div className="w-full overflow-x-auto scrollbar-hide py-2" dir="rtl">
                  <div className="inline-flex gap-1 px-8 w-max" dir="ltr">
                    {(() => {
                      const cols = 16; 
                      const today = new Date();
                      const grid = [];
                      const eMap = new Map((entries || []).map(e => [e.date, e.hours]));
                      
                      for(let i = cols - 1; i >= 0; i--) {
                        const week = [];
                        for(let j = 0; j < 7; j++) {
                          const d = new Date(today);
                          d.setUTCDate(d.getUTCDate() - (i * 7 + (6 - j)));
                          const ds = d.toISOString().split('T')[0];
                          const hours = eMap.get(ds) || 0;
                          let intensityClass = 'bg-[var(--b)] opacity-30';
                          if(hours > 0 && hours <= 4) intensityClass = 'bg-[var(--a)] opacity-40';
                          else if(hours > 4 && hours <= 8) intensityClass = 'bg-[var(--a)] opacity-70';
                          else if(hours > 8) intensityClass = 'bg-[var(--a)] opacity-100 shadow-[0_0_8px_var(--a)] shadow-[var(--a)]/50';
                          
                          week.push(
                            <div 
                              key={ds}
                              className={`w-3.5 h-3.5 rounded-[3px] transition-all hover:scale-125 hover:z-10 ${intensityClass}`}
                              title={`${ds}: ${hours}h`}
                            />
                          );
                        }
                        grid.push(<div key={i} className="flex flex-col gap-1">{week}</div>);
                      }
                      return grid;
                    })()}
                  </div>
                </div>
              </div>
            </div>
          </div>

        </motion.div>

        {/* Carousel Indicators */}
        <div className="flex justify-center items-center gap-1.5 mt-4">
          <button 
            onClick={() => { haptic(5); setWidgetIdx(0); }} 
            className={`transition-all duration-300 rounded-full h-1.5 ${widgetIdx === 0 ? 'w-4 bg-[var(--t1)]' : 'w-1.5 bg-[var(--b)]'}`} 
            aria-label={t('Slide 1')}
          />
          <button 
            onClick={() => { haptic(5); setWidgetIdx(1); }} 
            className={`transition-all duration-300 rounded-full h-1.5 ${widgetIdx === 1 ? 'w-4 bg-[var(--t1)]' : 'w-1.5 bg-[var(--b)]'}`} 
            aria-label={t('Slide 2')}
          />
          <button 
            onClick={() => { haptic(5); setWidgetIdx(2); }} 
            className={`transition-all duration-300 rounded-full h-1.5 ${widgetIdx === 2 ? 'w-4 bg-[var(--t1)]' : 'w-1.5 bg-[var(--b)]'}`} 
            aria-label={t('Slide 3')}
          />
        </div>
      </div>

    </div>
  );
};
