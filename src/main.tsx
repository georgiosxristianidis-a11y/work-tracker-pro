import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import './index.css';
import { registerSW } from 'virtual:pwa-register';

const startSW = () => {
  registerSW({ immediate: true });
};
if (document.readyState === 'complete') {
  startSW();
} else {
  window.addEventListener('load', startSW, { once: true });
}

// Ask the browser not to evict this origin's storage (IndexedDB and the
// Supabase session in localStorage). Chromium and Safari decide silently;
// Firefox may ask once. A refusal leaves best-effort storage as before.
if (navigator.storage?.persist) {
  navigator.storage
    .persisted()
    .then((isPersisted) => isPersisted || navigator.storage.persist())
    .catch(() => {});
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
