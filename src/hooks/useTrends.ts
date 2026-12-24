import { useMemo, useCallback } from 'react';
import { Entry } from '../lib/db';
import { calcEarnings as computeEarnings } from '../lib/calculator';
import { shiftMonth } from '../lib/utils';
import { AppSettings, MONTH_NAMES, MONTH_NAMES_RUS, MONTH_NAMES_GR } from '../constants';

/** Last N months, every stored month, or an inclusive custom range of 'YYYY-MM' keys. */
export type ChartPeriod = 3 | 6 | 12 | 'all' | { from: string; to: string };

const toMonthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** Inclusive list of 'YYYY-MM' keys from `from` to `to`. */
const listMonths = (from: string, to: string): string[] => {
  const keys: string[] = [];
  for (let d = new Date(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, 1); toMonthKey(d) <= to; d = shiftMonth(d, 1)) {
    keys.push(toMonthKey(d));
  }
  return keys;
};

const EMPTY_MONTHS: string[] = [];
const EMPTY_CHART: Array<{ month: string; fullMonth: string; earnings: number; goal: number }> = [];

export function useTrends(
  entries: Entry[],
  historyEntries: Entry[],
  settings: AppSettings,
  viewDate: Date,
  chartPeriod: ChartPeriod,
  computeChart = true
) {
  const { rate, overtime, normal } = settings;
  const calcEarnings = useCallback((hours: number) => {
    return computeEarnings(hours, { rate, overtime, normal });
  }, [rate, overtime, normal]);

  const totalEarned = useMemo(() => {
    const base = entries.reduce((s, e) => s + calcEarnings(e.hours), 0);
    return base + (settings.bonus || 0) - (settings.deduction || 0);
  }, [entries, settings, calcEarnings]);

  const totalHours = useMemo(() => entries.reduce((s, e) => s + e.hours, 0), [entries]);
  
  const goalPct = settings.goal > 0 
    ? Math.min(100, Math.max(0, Math.round(((totalEarned || 0) / settings.goal) * 100))) 
    : 0;

  const lastMonth = toMonthKey(viewDate);

  // Months from the earliest entry to the latest of: viewed month, current month, newest entry; feeds "All time" and the custom range pickers.
  const availableMonths = useMemo(() => {
    if (!computeChart) return EMPTY_MONTHS;
    const entryMonths = historyEntries.map((e) => e.date.slice(0, 7));
    const earliest = entryMonths.reduce((min, m) => (m < min ? m : min), lastMonth);
    const latest = [toMonthKey(new Date()), ...entryMonths].reduce((max, m) => (m > max ? m : max), lastMonth);
    return listMonths(earliest, latest);
  }, [computeChart, historyEntries, lastMonth]);

  const chartData = useMemo(() => {
    if (!computeChart) return EMPTY_CHART;
    const monthNames = settings.language === 'RUS' ? MONTH_NAMES_RUS
      : settings.language === 'GR' ? MONTH_NAMES_GR
      : MONTH_NAMES;
    let keys: string[];
    if (chartPeriod === 'all') {
      keys = availableMonths;
    } else if (typeof chartPeriod === 'number') {
      keys = listMonths(toMonthKey(shiftMonth(viewDate, -(chartPeriod - 1))), lastMonth);
    } else {
      keys = chartPeriod.from <= chartPeriod.to
        ? listMonths(chartPeriod.from, chartPeriod.to)
        : listMonths(chartPeriod.to, chartPeriod.from);
    }
    const showYear = keys.length > 12;
    const months = keys.map((key) => {
      const name = monthNames[Number(key.slice(5, 7)) - 1].slice(0, 3);
      return {
        month: showYear ? `${name} '${key.slice(2, 4)}` : name,
        fullMonth: key,
        earnings: 0,
        goal: settings.goal || 0
      };
    });
    const byMonth = new Map(months.map((m) => [m.fullMonth, m]));

    historyEntries.forEach(e => {
      const m = byMonth.get(e.date.slice(0, 7));
      if (m) m.earnings += calcEarnings(e.hours) || 0;
    });

    return months;
  }, [computeChart, historyEntries, viewDate, lastMonth, availableMonths, settings.goal, settings.language, calcEarnings, chartPeriod]);

  return {
    calcEarnings,
    totalEarned,
    totalHours,
    goalPct,
    chartData,
    availableMonths
  };
}
