import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { workbox } from './pwa.workbox';
import { sharedSchemaFsAllow, sharedSchemaResolve } from './shared-schema.config';
import pkg from './package.json' with { type: 'json' };

const appVersion = String(process.env.JIZHANG_VERSION || pkg.version).replace(/[^0-9A-Za-z._+-]/g, '') || pkg.version;
const buildTime = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 16).replace('T', ' ') + '（UTC+8）';

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(appVersion), __BUILD_TIME__: JSON.stringify(buildTime) },
  build: { target: 'es2022', sourcemap: false, assetsInlineLimit: 0 },
  resolve: sharedSchemaResolve,
  server: { host: true, fs: { allow: sharedSchemaFsAllow } },
  preview: { host: true, allowedHosts: true },
  plugins: [
    {
      name: 'jizhang-version-meta',
      transformIndexHtml(html: string) {
        if (html.includes('name="app-version"') || html.includes("name='app-version'")) return html;
        return html.replace('</head>', `    <meta name="app-version" content="${appVersion}" />\n  </head>`);
      },
    },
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
      workbox,
    }),
  ],
});
