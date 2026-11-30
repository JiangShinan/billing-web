import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/app.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Service Worker：预缓存 App Shell，离线可用（US-02）；新版本就绪时提示刷新而不是静默替换
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void import('virtual:pwa-register').then(({ registerSW }) => {
    const update = registerSW({
      onNeedRefresh: () => window.dispatchEvent(new CustomEvent('jz:need-refresh', { detail: () => update(true) })),
    });
  });
}
