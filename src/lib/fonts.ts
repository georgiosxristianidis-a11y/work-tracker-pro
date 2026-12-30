// Font catalog for the Fonts screen. Faces are declared in src/fonts.css; the
// choice is stored per device in localStorage and applied as CSS variables
// --font-text and --font-num on <html> (see main.tsx and FontsScreen.tsx).

export const TEXT_FONT_STORAGE_KEY = 'wt_font_text';
export const NUM_FONT_STORAGE_KEY = 'wt_font_num';

export type TextFontId = 'epilogue' | 'inter' | 'manrope' | 'geologica' | 'ibm-plex-sans' | 'literata' | 'montserrat' | 'open-sans';
export type NumFontId = 'epilogue' | 'inter' | 'manrope' | 'jetbrains-mono' | 'geist-mono' | 'space-grotesk' | 'montserrat';

/** Scripts a text font has glyphs for; missing scripts fall back to the system font. */
export type ScriptCoverage = 'latin' | 'latin-cyrillic' | 'latin-cyrillic-greek';

export interface TextFontOption {
  id: TextFontId;
  label: string;
  family: string;
  coverage: ScriptCoverage;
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
  { id: 'epilogue', label: 'Epilogue', family: 'Epilogue Variable', coverage: 'latin' },
  { id: 'inter', label: 'Inter', family: 'Inter Variable', coverage: 'latin-cyrillic-greek' },
  { id: 'manrope', label: 'Manrope', family: 'Manrope Variable', coverage: 'latin-cyrillic-greek' },
  { id: 'geologica', label: 'Geologica', family: 'Geologica Variable', coverage: 'latin-cyrillic-greek' },
  { id: 'ibm-plex-sans', label: 'IBM Plex Sans', family: 'IBM Plex Sans Variable', coverage: 'latin-cyrillic-greek' },
  { id: 'literata', label: 'Literata', family: 'Literata Variable', coverage: 'latin-cyrillic-greek' },
  { id: 'montserrat', label: 'Montserrat', family: 'Montserrat Variable', coverage: 'latin-cyrillic' },
  { id: 'open-sans', label: 'Open Sans', family: 'Open Sans Variable', coverage: 'latin-cyrillic-greek' },
] as const;

export const NUM_FONTS: readonly NumFontOption[] = [
  { id: 'epilogue', label: 'Epilogue', family: 'Num Epilogue' },
  { id: 'inter', label: 'Inter', family: 'Num Inter' },
  { id: 'manrope', label: 'Manrope', family: 'Num Manrope' },
  { id: 'jetbrains-mono', label: 'JetBrains Mono', family: 'Num JetBrains Mono' },
  { id: 'geist-mono', label: 'Geist Mono', family: 'Num Geist Mono' },
  { id: 'space-grotesk', label: 'Space Grotesk', family: 'Num Space Grotesk' },
  { id: 'montserrat', label: 'Montserrat', family: 'Num Montserrat' },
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
