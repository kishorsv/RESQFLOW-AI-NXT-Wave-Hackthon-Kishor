import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

// Tier 1 Google Maps Platform Demo Key Quota Defense (registered BEFORE React mounts)
declare global {
  interface Window {
    gm_authFailure?: () => void;
    __gmpQuotaExceeded?: boolean;
  }
}

const triggerGmpQuotaExceeded = () => {
  if (!window.__gmpQuotaExceeded) {
    window.__gmpQuotaExceeded = true;
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
};

window.gm_authFailure = () => {
  triggerGmpQuotaExceeded();
};

const origConsoleError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  const joined = args.map((a) => (typeof a === 'string' ? a : '')).join(' ');
  if (
    joined.includes('OverQuotaMapError') ||
    joined.includes('QuotaExceeded') ||
    joined.includes('exceeded your request quota') ||
    joined.includes('RefererNotAllowedMapError')
  ) {
    triggerGmpQuotaExceeded();
  }
  origConsoleError(...args);
};

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
