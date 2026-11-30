// SEC-01 共享步骤：首次联网加载并等 Service Worker 接管页面（WebKit / Chromium 两个 spec 共用）。
import { expect, type Page } from '@playwright/test';

export const API_PATHS = ['/api/v1/auth/login?return=/', '/api/v1/health'];

export async function swReady(page: Page) {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 10_000 }).toBe(true);
}

/** 当前页是不是 App 的 index.html（App Shell 的标志：#root 里渲染出“记一笔”按钮，或文档标题为“记账”且有 #root） */
export const isAppShell = (page: Page) =>
  page.evaluate(() => !!document.querySelector('#root') && document.title === '记账').catch(() => false);
