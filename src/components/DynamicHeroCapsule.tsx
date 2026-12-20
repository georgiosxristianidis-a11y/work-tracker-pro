import React from 'react';
import { motion } from 'motion/react';
import { Plus, CalendarPlus } from 'lucide-react';
import type { SmartFillPreview } from '../hooks/useQuickFill';

export interface DynamicHeroCapsuleProps {
  preview: SmartFillPreview;
  onLogDay: (date: string) => void;
  onFillDays: () => void;
  t: (key: string) => string;
  haptic?: (pattern: number | number[]) => void;
}

const toDateKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Workspace card: shows the one action the month needs right now.
 * - only today is empty      -> open today's entry
 * - several workdays empty   -> smart fill up to today (with undo toast)
 * - nothing empty            -> quiet "All set", no action
 */
export const DynamicHeroCapsule: React.FC<DynamicHeroCapsuleProps> = ({
  preview,
  onLogDay,
  onFillDays,
  t,
  haptic,
}) => {
  const todayKey = toDateKey(new Date());
  const missing = preview.canSmartFill ? preview.datesToFill : [];
  const mode: 'today' | 'fill' | 'done' =
    missing.length === 0 ? 'done' : missing.length === 1 && missing[0] === todayKey ? 'today' : 'fill';

  return (
    <div className="p-5 rounded-card apple-glass-panel flex flex-col gap-3 min-h-[148px]">
      <span className="text-xs font-black uppercase tracking-widest text-[var(--t3)]">{t('Workspace')}</span>

      <div className="flex-1 flex items-center justify-between gap-4">
        <div className="flex flex-col min-w-0">
          {mode === 'fill' ? (
            <div className="flex items-baseline gap-1.5">
              <span className="text-4xl font-black tracking-tight text-[var(--t1)] tabular-nums">{missing.length}</span>
              <span className="text-sm font-bold text-[var(--t3)]">{t('days')}</span>
            </div>
          ) : (
            <span className="text-2xl font-black tracking-tight text-[var(--t1)]">
              {mode === 'today' ? t('Today') : t('All set')}
            </span>
          )}
          {mode !== 'fill' && (
            <span className="text-micro font-semibold text-[var(--t3)] mt-1 truncate">
              {mode === 'today' ? t('Not logged yet') : t('Every workday is logged')}
            </span>
          )}
        </div>

        {mode !== 'done' && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={() => {
              if (haptic) haptic(12);
              if (mode === 'today') onLogDay(todayKey);
              else onFillDays();
            }}
            className="flex items-center gap-1.5 h-10 px-4 rounded-full bg-[var(--a)] text-[var(--bg)] font-bold text-xs shrink-0 hover:opacity-90 transition-opacity"
          >
            {mode === 'today' ? <Plus size={14} strokeWidth={2.5} /> : <CalendarPlus size={14} strokeWidth={2} />}
            <span className="whitespace-nowrap">{mode === 'today' ? t('Log today') : t('Fill 1st to Today')}</span>
          </motion.button>
        )}
      </div>
    </div>
  );
};
