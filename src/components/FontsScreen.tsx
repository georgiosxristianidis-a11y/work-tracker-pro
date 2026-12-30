import React from 'react';
import { ChevronLeft, Check } from 'lucide-react';
import {
  FONT_PAIRS,
  NUM_FONTS,
  NUM_FONT_STORAGE_KEY,
  TEXT_FONTS,
  TEXT_FONT_STORAGE_KEY,
  cssFamily,
  findNumFont,
  findTextFont,
  type FontPair,
  type NumFontId,
  type ScriptCoverage,
  type TextFontId,
} from '../lib/fonts';

interface FontsScreenProps {
  t: (key: string) => string;
  curSym: string;
  haptic: (pattern?: number | number[], enabled?: boolean) => void;
  onBack: () => void;
}

interface FontCardProps {
  selected: boolean;
  label: string;
  note?: string;
  onSelect: () => void;
  children: React.ReactNode;
}

function readStoredFont(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storeFontChoice(pair: FontPair): void {
  const root = document.documentElement.style;
  root.setProperty('--font-text', cssFamily(findTextFont(pair.text).family));
  root.setProperty('--font-num', cssFamily(findNumFont(pair.num).family));
  try {
    localStorage.setItem(TEXT_FONT_STORAGE_KEY, pair.text);
    localStorage.setItem(NUM_FONT_STORAGE_KEY, pair.num);
  } catch {
    // Storage unavailable: the choice still applies until reload.
  }
}

function textPreviewFamily(family: string): string {
  return `${cssFamily(family)}, ui-sans-serif, system-ui, sans-serif`;
}

function coverageNote(coverage: ScriptCoverage, t: (key: string) => string): string | undefined {
  if (coverage === 'latin') return t('Latin only');
  if (coverage === 'latin-cyrillic') return t('No Greek');
  return undefined;
}

function numPreviewFamily(id: NumFontId): string {
  return `${cssFamily(findNumFont(id).family)}, var(--font-text), sans-serif`;
}

const FontCard = ({ selected, label, note, onSelect, children }: FontCardProps) => (
  <button
    type="button"
    onClick={onSelect}
    aria-pressed={selected}
    className={`relative shrink-0 w-32 snap-start text-left p-3 rounded-panel border transition-colors ${selected ? 'bg-[var(--a-bg)] border-[var(--a-b)]' : 'apple-glass-btn border-[var(--b)] hover:bg-[var(--b)]'}`}
  >
    {selected && <Check size={14} className="absolute top-2.5 right-2.5 text-[var(--a-text)]" />}
    <div className="h-12 flex items-center text-[var(--t1)]">{children}</div>
    <span className="block mt-2 text-xs font-black text-[var(--t1)] truncate">{label}</span>
    {note && <span className="block text-micro leading-tight font-bold text-[var(--t3)] uppercase tracking-wider">{note}</span>}
  </button>
);

export const FontsScreen = ({ t, curSym, haptic, onBack }: FontsScreenProps) => {
  const rootRef = React.useRef<HTMLDivElement>(null);
  // Opened from a scrolled Settings list: start at the top so the header and preview are visible.
  React.useLayoutEffect(() => {
    for (let el = rootRef.current?.parentElement; el; el = el.parentElement) el.scrollTop = 0;
  }, []);

  const [pair, setPair] = React.useState<FontPair>(() => ({
    text: findTextFont(readStoredFont(TEXT_FONT_STORAGE_KEY)).id,
    num: findNumFont(readStoredFont(NUM_FONT_STORAGE_KEY)).id,
  }));

  const choose = (next: FontPair) => {
    setPair(next);
    storeFontChoice(next);
    haptic(10);
  };
  const chooseText = (text: TextFontId) => choose({ ...pair, text });
  const chooseNum = (num: NumFontId) => choose({ ...pair, num });

  const sampleRows = [
    { hours: '8.5', amount: '102.00' },
    { hours: '11', amount: '132.00' },
    { hours: '7.25', amount: '87.00' },
  ];

  return (
    <div ref={rootRef} className="space-y-6">
      <div className="px-1 mt-6 flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          className="p-1.5 rounded-full border border-[var(--b)] bg-[var(--bg-1)] text-[var(--t2)] hover:text-[var(--t1)] hover:bg-[var(--b)] active:scale-95 transition-[color,background-color,transform]"
          aria-label={t('Settings')}
        >
          <ChevronLeft size={18} strokeWidth={1.5} />
        </button>
        <span className="text-xs font-black text-[var(--t3)]">{t('Fonts')}</span>
      </div>

      <div className="rounded-card apple-glass-panel p-5 space-y-4" aria-live="polite">
        <span className="text-[9px] font-bold text-[var(--t2)] uppercase tracking-wider">{t('Preview')}</span>
        <p className="text-sm font-bold text-[var(--t1)]">{t('Shift closed: 8.5 hours at 12 € per hour')}</p>
        <div>
          <span className="text-[9px] font-bold text-[var(--t3)] uppercase tracking-wider block">{t('Monthly Earnings')}</span>
          <span className="text-4xl font-black tracking-tight text-[var(--t1)]">1284.50 {curSym}</span>
        </div>
        <div className="space-y-1.5">
          {sampleRows.map((row) => (
            <div key={row.amount} className="flex items-center justify-between text-sm">
              <span className="font-semibold text-[var(--t2)]">{t('Hours')} {row.hours}</span>
              <span className="font-black text-[var(--t1)]">{row.amount} {curSym}</span>
            </div>
          ))}
        </div>
      </div>

      <section className="space-y-2">
        <span className="text-[9px] font-bold text-[var(--t2)] uppercase tracking-wider px-1">{t('Font pairs')}</span>
        <div className="grid grid-cols-2 gap-2">
          {FONT_PAIRS.map((option) => {
            const selected = option.text === pair.text && option.num === pair.num;
            const textFont = findTextFont(option.text);
            const numFont = findNumFont(option.num);
            return (
              <button
                key={`${option.text}-${option.num}`}
                type="button"
                onClick={() => choose(option)}
                aria-pressed={selected}
                className={`relative text-left p-3 rounded-panel border transition-colors ${selected ? 'bg-[var(--a-bg)] border-[var(--a-b)]' : 'apple-glass-btn border-[var(--b)] hover:bg-[var(--b)]'}`}
              >
                {selected && <Check size={14} className="absolute top-2.5 right-2.5 text-[var(--a-text)]" />}
                <div className="flex items-baseline gap-2 text-[var(--t1)]">
                  <span className="text-2xl font-bold" style={{ fontFamily: textPreviewFamily(textFont.family) }}>Aa</span>
                  <span className="text-2xl font-bold" style={{ fontFamily: numPreviewFamily(option.num) }}>123</span>
                </div>
                <span className="block mt-1.5 text-[11px] font-black text-[var(--t1)] truncate">{textFont.label}</span>
                <span className="block text-[11px] font-bold text-[var(--t3)] truncate">+ {numFont.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="space-y-2">
        <span className="text-[9px] font-bold text-[var(--t2)] uppercase tracking-wider px-1">{t('Text')}</span>
        <div className="flex gap-2 overflow-x-auto snap-x scrollbar-hide -mx-1 px-1 pb-1">
          {TEXT_FONTS.map((font) => (
            <FontCard
              key={font.id}
              selected={pair.text === font.id}
              label={font.label}
              note={coverageNote(font.coverage, t)}
              onSelect={() => chooseText(font.id)}
            >
              <span className="text-xl font-bold" style={{ fontFamily: textPreviewFamily(font.family) }}>Aa Бб Γγ</span>
            </FontCard>
          ))}
        </div>
      </section>

      <section className="space-y-2 pb-8">
        <span className="text-[9px] font-bold text-[var(--t2)] uppercase tracking-wider px-1">{t('Digits')}</span>
        <div className="flex gap-2 overflow-x-auto snap-x scrollbar-hide -mx-1 px-1 pb-1">
          {NUM_FONTS.map((font) => (
            <FontCard key={font.id} selected={pair.num === font.id} label={font.label} onSelect={() => chooseNum(font.id)}>
              <span className="text-xl font-bold" style={{ fontFamily: numPreviewFamily(font.id) }}>
                0123 {curSym}
              </span>
            </FontCard>
          ))}
        </div>
      </section>
    </div>
  );
};
