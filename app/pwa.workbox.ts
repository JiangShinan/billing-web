// Workbox（vite-plugin-pwa generateSW）配置，单独成文件便于单测。
import type { VitePWAOptions } from 'vite-plugin-pwa';
/** 不能被 Service Worker 当成 SPA 导航回退的路径（F2：/api/ 下的整页跳转必须到达服务器，如 Access 登录） */
export const NAVIGATE_FALLBACK_DENYLIST = [/^\/api\//];

export const workbox: VitePWAOptions['workbox'] = {
  // 预缓存 App Shell + 字体 + 图标 + 插画（v1.3 空状态与 hero 远山，离线也要显示）；启动屏图片较多，只在用到时缓存
  globPatterns: ['**/*.{js,css,html,woff2}', 'assets/*.webp', 'icons/*.png', 'apple-touch-icon.png', 'favicon.png'],
  navigateFallback: '/index.html',
  navigateFallbackDenylist: NAVIGATE_FALLBACK_DENYLIST,
  cleanupOutdatedCaches: true,
  // 只缓存启动屏图片；/api/* 不进任何运行时缓存（F2、安全评审 08 §7 I）
  runtimeCaching: [{ urlPattern: /\/splash\/.*\.png$/, handler: 'CacheFirst', options: { cacheName: 'splash' } }],
};
