import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/app.css';
import { App } from './App';
import { bootServiceWorker } from './core/sw-boot';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Service Worker：预缓存 App Shell，离线可用（US-02）；新版本就绪时提示更新而不是静默替换。
// 启动 / 切回前台 / 每 30 分钟主动检查更新；提示条全局挂载（UpdateBanner），状态粘性，不会因为时序丢失。
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void import('virtual:pwa-register').then(({ registerSW }) => bootServiceWorker(registerSW));
}
