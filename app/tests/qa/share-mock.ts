// 共享工具：模拟 navigator.share / canShare（Linux WebKit 没有 Web Share）。
// 页面里用 window.__qaShare.mode 控制下一次 share 的结果，calls 记录每次调用（文件名、是否有用户激活）。
import type { Page } from '@playwright/test';

export type ShareMode = 'resolve' | 'NotAllowedError' | 'AbortError' | 'TypeError';
export interface ShareCall {
  files: string[];
  active: boolean | null;
}

export async function installShareMock(page: Page, mode: ShareMode = 'resolve') {
  await page.addInitScript((m) => {
    const w = window as unknown as { __qaShare: { mode: string; calls: ShareCall[] } };
    w.__qaShare = { mode: m, calls: [] };
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: { files?: File[] }) => {
        const ua = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
        w.__qaShare.calls.push({ files: (data.files ?? []).map((f) => f.name), active: ua?.isActive ?? null });
        const mode = w.__qaShare.mode;
        if (mode === 'resolve') return;
        throw new DOMException(`QA 模拟：${mode}`, mode);
      },
    });
  }, mode);
}

export const setShareMode = (page: Page, mode: ShareMode) =>
  page.evaluate((m) => {
    (window as unknown as { __qaShare: { mode: string } }).__qaShare.mode = m;
  }, mode);

export const shareCalls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __qaShare: { calls: ShareCall[] } }).__qaShare.calls);
