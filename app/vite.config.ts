import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

const buildTime = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 16).replace('T', ' ') + '（UTC+8）';

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __BUILD_TIME__: JSON.stringify(buildTime) },
  build: { target: 'es2022', sourcemap: false, assetsInlineLimit: 0 },
  server: { host: true },
  preview: { host: true, allowedHosts: true },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.png', 'apple-touch-icon.png', 'fonts/jz-serif.woff2'],
      manifest: {
        id: '/',
        name: '记账',
        short_name: '记账',
        description: '自用记账：3 秒记一笔，数据在自己手里',
        lang: 'zh-CN',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#F6F1E4',
        theme_color: '#F6F1E4',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // 预缓存 App Shell + 字体 + 图标；启动屏图片较多，只在用到时缓存
        globPatterns: ['**/*.{js,css,html,woff2}', 'icons/*.png', 'apple-touch-icon.png', 'favicon.png'],
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
        runtimeCaching: [{ urlPattern: /\/splash\/.*\.png$/, handler: 'CacheFirst', options: { cacheName: 'splash' } }],
      },
    }),
  ],
});
