// Font catalog for the Fonts screen. Faces are declared in src/fonts.css; the
// choice is stored per device in localStorage and applied as CSS variables
// --font-text and --font-num on <html> (see main.tsx and FontsScreen.tsx).

export const TEXT_FONT_STORAGE_KEY = 'wt_font_text';
export const NUM_FONT_STORAGE_KEY = 'wt_font_num';

export type TextFontId = 'epilogue' | 'inter' | 'manrope' | 'geologica' | 'ibm-plex-sans' | 'literata';
export type NumFontId = 'epilogue' | 'inter' | 'manrope' | 'jetbrains-mono' | 'geist-mono' | 'space-grotesk';

export interface TextFontOption {
  id: TextFontId;
  label: string;
  family: string;
  /** false when the font has no Cyrillic or Greek glyphs (those fall back to the system font). */
  coversCyrillicGreek: boolean;
}

export interface NumFontOption {
  id: NumFontId;
  label: string;
  family: string;
}

export interface FontPair {
  text: TextFontId;
  num: NumFontId;
}

export const TEXT_FONTS: readonly TextFontOption[] = [
  { id: 'epilogue', label: 'Epilogue', family: 'Epilogue Variable', coversCyrillicGreek: false },
  { id: 'inter', label: 'Inter', family: 'Inter Variable', coversCyrillicGreek: true },
  { id: 'manrope', label: 'Manrope', family: 'Manrope Variable', coversCyrillicGreek: true },
  { id: 'geologica', label: 'Geologica', family: 'Geologica Variable', coversCyrillicGreek: true },
  { id: 'ibm-plex-sans', label: 'IBM Plex Sans', family: 'IBM Plex Sans Variable', coversCyrillicGreek: true },
  { id: 'literata', label: 'Literata', family: 'Literata Variable', coversCyrillicGreek: true },
] as const;

export const NUM_FONTS: readonly NumFontOption[] = [
  { id: 'epilogue', label: 'Epilogue', family: 'Num Epilogue' },
  { id: 'inter', label: 'Inter', family: 'Num Inter' },
  { id: 'manrope', label: 'Manrope', family: 'Num Manrope' },
  { id: 'jetbrains-mono', label: 'JetBrains Mono', family: 'Num JetBrains Mono' },
  { id: 'geist-mono', label: 'Geist Mono', family: 'Num Geist Mono' },
  { id: 'space-grotesk', label: 'Space Grotesk', family: 'Num Space Grotesk' },
] as const;

export const DEFAULT_FONT_PAIR: FontPair = { text: 'epilogue', num: 'epilogue' };

export const FONT_PAIRS: readonly FontPair[] = [
  DEFAULT_FONT_PAIR,
  { text: 'inter', num: 'jetbrains-mono' },
  { text: 'manrope', num: 'space-grotesk' },
  { text: 'literata', num: 'geist-mono' },
] as const;

export function findTextFont(id: string | null): TextFontOption {
  return TEXT_FONTS.find((font) => font.id === id) ?? TEXT_FONTS[0];
}

export function findNumFont(id: string | null): NumFontOption {
  return NUM_FONTS.find((font) => font.id === id) ?? NUM_FONTS[0];
}

/** Quoted family name for use as a CSS custom property value. */
export function cssFamily(family: string): string {
  return `"${family}"`;
}
