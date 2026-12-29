import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { loadTranslationDict } from './hooks/useTranslation.ts';
import { NUM_FONT_STORAGE_KEY, TEXT_FONT_STORAGE_KEY, cssFamily, findNumFont, findTextFont } from './lib/fonts.ts';
import './index.css';
import './fonts.css';

// Synchronous, CSP-safe pre-mount hydration of last chosen theme & language hint
// prevents a post-FCP full-document style recalculation and starts loading RUS/GR
// dictionaries in parallel with IndexedDB initialization.
try {
  const savedTheme = localStorage.getItem('wt_theme');
  const initialTheme: 'light' | 'dark' | 'indigo' =
    savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'indigo' ? savedTheme : 'light';
  if (document.documentElement.className !== initialTheme) {
    document.documentElement.className = initialTheme;
  }
  const themeColors: Record<'light' | 'dark' | 'indigo', string> = {
    light: '#f4f1ea',
    dark: '#0a0a0f',
    indigo: '#0d0f1e',
  };
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColors[initialTheme]);
  const savedTextFont = localStorage.getItem(TEXT_FONT_STORAGE_KEY);
  const savedNumFont = localStorage.getItem(NUM_FONT_STORAGE_KEY);
  if (savedTextFont) {
    document.documentElement.style.setProperty('--font-text', cssFamily(findTextFont(savedTextFont).family));
  }
  if (savedNumFont) {
    document.documentElement.style.setProperty('--font-num', cssFamily(findNumFont(savedNumFont).family));
  }
  const savedLang = localStorage.getItem('wt_lang');
  if (savedLang === 'RUS' || savedLang === 'GR') {
    void loadTranslationDict(savedLang).catch(() => {});
  }
} catch {
  // Storage unavailable (e.g. private browsing restrictions)
}

const scheduleIdleMaintenance = () => {
  const run = () => {
    void import('virtual:pwa-register')
      .then(({ registerSW }) => {
        registerSW({ immediate: true });
      })
      .catch(() => {});

    // Ask the browser not to evict this origin's storage (IndexedDB and the
    // Supabase session in localStorage). Chromium and Safari decide silently;
    // Firefox may ask once. A refusal leaves best-effort storage as before.
    if (navigator.storage?.persist) {
      navigator.storage
        .persisted()
        .then((isPersisted) => isPersisted || navigator.storage.persist())
        .catch(() => {});
    }
  };

  if (typeof window.requestIdleCallback === 'function') {
    window.setTimeout(() => {
      window.requestIdleCallback(run, { timeout: 4000 });
    }, 2500);
  } else {
    globalThis.setTimeout(run, 3500);
  }
};

if (document.readyState === 'complete') {
  scheduleIdleMaintenance();
} else {
  window.addEventListener('load', scheduleIdleMaintenance, { once: true });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
